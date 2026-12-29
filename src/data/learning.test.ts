import { describe, expect, it } from 'vitest';
import {
  BOOK_RECS,
  GLOSSARY,
  LEARNING_RESOURCES,
  articleToReaderDocument,
  bookToReaderDocument,
  generateMcqRound,
  highlightSegments,
  readerPlainText,
  resourceToReaderDocument,
  searchReaderDocument,
  estimateSectionTime,
} from './learning';
import { MOTIVATIONAL_WEB_NOTES, SHEIKH_WEB_NOTES } from './webNotes';

describe('curated learning resources', () => {
  it('every resource has a Bangla summary matching the English one (#129)', () => {
    for (const r of LEARNING_RESOURCES) {
      expect(r.summaryBn.length, r.id).toBe(r.summary.length);
      for (const p of r.summaryBn) {
        // Bengali script block, and not a copy of the English text.
        expect(p, r.id).toMatch(/[\u0980-\u09FF]/);
        expect(r.summary).not.toContain(p);
      }
    }
  });

  it('every resource has Bangla tagline, key takeaways and reflection', () => {
    for (const r of LEARNING_RESOURCES) {
      expect(r.taglineBn, r.id).toMatch(/[\u0980-\u09FF]/);
      expect(r.keyPointsBn.length, r.id).toBe(r.keyPoints.length);
      for (const p of r.keyPointsBn) {
        expect(p, r.id).toMatch(/[\u0980-\u09FF]/);
        expect(r.keyPoints).not.toContain(p);
      }
      expect(r.reflectionPromptBn, r.id).toMatch(/[\u0980-\u09FF]/);
      const doc = resourceToReaderDocument(r);
      // No reader section falls back to English in Bangla mode.
      for (const section of doc.sections) {
        expect(section.paragraphsBn.length, `${r.id}:${section.id}`).toBe(
          section.paragraphsEn.length,
        );
      }
      expect(readerPlainText(doc, 'bn')).toContain(r.keyPointsBn[0]);
      expect(readerPlainText(doc, 'bn')).toContain(r.reflectionPromptBn);
    }
    for (const b of BOOK_RECS) {
      expect(b.whyBn, b.id).toMatch(/[\u0980-\u09FF]/);
      const doc = bookToReaderDocument(b);
      expect(doc.sections[0].paragraphsBn).toEqual([b.whyBn]);
    }
    for (const g of GLOSSARY) {
      expect(g.termBn, g.term).toMatch(/[\u0980-\u09FF]/);
      expect(g.meaningBn, g.term).toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('the panic key takeaway carries the medical caveat in EN and BN', () => {
    const r = LEARNING_RESOURCES[0];
    expect(r.keyPoints[0]).toMatch(/call 999 first/);
    expect(r.keyPoints[0]).not.toMatch(/not dangerous/);
    expect(r.keyPointsBn[0]).toContain('999');
    expect(r.keyPointsBn[0]).toMatch(/জরুরি চিকিৎসা/);
  });

  it('every resource links to an https official source', () => {
    for (const r of LEARNING_RESOURCES) {
      expect(r.sourceUrl, r.id).toMatch(/^https:\/\//);
      expect(r.sourceChecked, r.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe('web-sourced notes (#128)', () => {
  it('every note is a labelled summary with an https source link', () => {
    for (const note of [...SHEIKH_WEB_NOTES, ...MOTIVATIONAL_WEB_NOTES]) {
      expect(note.summary, note.id).toMatch(/^Summary/);
      expect(note.sourceUrl, note.id).toMatch(/^https:\/\//);
      expect(note.sourceName.length, note.id).toBeGreaterThan(0);
    }
  });

  it('sheikh and motivational notes stay separate', () => {
    const sheikhIds = new Set(SHEIKH_WEB_NOTES.map((n) => n.id));
    for (const note of MOTIVATIONAL_WEB_NOTES) {
      expect(sheikhIds.has(note.id)).toBe(false);
    }
  });
});

describe('in-app reader documents', () => {
  it('builds resource chapters in both languages, not overview only', () => {
    const r = LEARNING_RESOURCES[0];
    const doc = resourceToReaderDocument(r);
    expect(doc.sections[0].id).toBe('overview');
    expect(doc.sections.length).toBeGreaterThanOrEqual(7);
    expect(doc.sections[doc.sections.length-2].id).toBe('key-points');
    expect(doc.sections[doc.sections.length-1].id).toBe('reflect');
    expect(doc.sections[0].paragraphsEn).toEqual(r.summary);
    expect(doc.sections[0].paragraphsBn).toEqual(r.summaryBn);
    // Every chapter has Bangla text: EN/BN chapter parity.
    for (const section of doc.sections) {
      expect(section.paragraphsEn.length).toBeGreaterThan(0);
      expect(section.paragraphsBn.length).toBeGreaterThan(0);
    }
    expect(doc.sourceUrl).toBe(r.sourceUrl);
    expect(readerPlainText(doc, 'bn')).toContain(r.summaryBn[0]);
  });

  it('builds a book document without pretending to host the book', () => {
    const doc = bookToReaderDocument(BOOK_RECS[0]);
    expect(doc.sections[0].paragraphsEn).toEqual([BOOK_RECS[0].why]);
    expect(readerPlainText(doc, 'en')).toContain('We do not host this book');
    expect(doc.sourceUrl).toBeUndefined();
  });

  it('builds an article document from the abstract, honest when missing', () => {
    const base = {
      id: 'MED:1',
      title: 'A study',
      authors: 'Doe J',
      journal: 'Journal',
      date: '2026-12-01',
      summary: null,
      url: 'https://doi.org/10.1000/example',
      isPreprint: false,
    };
    const withAbstract = articleToReaderDocument({
      ...base,
      abstract: 'First finding sentence here. Second finding sentence follows it.',
    });
    // Guide chapter first (both languages), abstract chapters after.
    expect(withAbstract.sections[0].id).toBe('how-to-read');
    expect(withAbstract.sections[0].paragraphsBn.length).toBeGreaterThan(0);
    expect(
      withAbstract.sections.flatMap((x) => x.paragraphsEn).join(' '),
    ).toContain('First finding');
    const without = articleToReaderDocument({ ...base, abstract: null });
    expect(
      without.sections.flatMap((x) => x.paragraphsEn).join(' '),
    ).toContain('abstract is unavailable');
    expect(generateMcqRound(without, { lang: 'en' })).toEqual([]);
  });
});

describe('all-chapters parity', () => {
  it('every resource and book has multiple EN+BN chapters', () => {
    for (const r of LEARNING_RESOURCES) {
      const doc = resourceToReaderDocument(r);
      expect(doc.sections.length, r.id).toBeGreaterThanOrEqual(7);
      for (const section of doc.sections) {
        expect(section.paragraphsBn.length, `${r.id}/${section.id}`).toBeGreaterThan(0);
      }
    }
    for (const b of BOOK_RECS) {
      const doc = bookToReaderDocument(b);
      expect(doc.sections.length, b.id).toBeGreaterThanOrEqual(4);
      for (const section of doc.sections) {
        expect(section.paragraphsBn.length, `${b.id}/${section.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('structured abstracts become one chapter per heading', () => {
    const doc = articleToReaderDocument({
      id: 'MED:2', title: 'Structured', authors: '', journal: 'J',
      date: '2026-01-01', summary: null, url: 'https://example.org',
      isPreprint: false,
      abstract:
        'BACKGROUND: Panic is common and disabling for many people worldwide. ' +
        'METHODS: We randomised two hundred adults to treatment or control. ' +
        'RESULTS: The treatment group improved more than the control group. ' +
        'CONCLUSIONS: The treatment may help and deserves further study.',
    });
    const ids = doc.sections.map((x) => x.id);
    expect(ids).toContain('abstract-background');
    expect(ids).toContain('abstract-methods');
    expect(ids).toContain('abstract-results');
    expect(ids).toContain('abstract-conclusions');
    expect(doc.sections[0].paragraphsBn.join(' ')).toContain('সারাংশ');
  });
});

describe('chapter search', () => {
  const doc = resourceToReaderDocument(LEARNING_RESOURCES[0]);

  it('finds a specific portion in English and Bangla, with its section', () => {
    const en = searchReaderDocument(doc, 'safety behaviours');
    expect(en.length).toBeGreaterThan(0);
    expect(en[0].sectionId).toBeDefined();
    expect(en[0].snippet.toLowerCase()).toContain('safety');
    const bn = searchReaderDocument(doc, 'প্যানিক চক্র');
    expect(bn.some((m) => m.lang === 'bn' && m.sectionId === 'overview')).toBe(true);
    expect(searchReaderDocument(doc, 'x')).toEqual([]);
    expect(searchReaderDocument(doc, 'zzzz-not-present')).toEqual([]);
  });

  it('matches section titles so a chapter can be jumped to by name', () => {
    const matches = searchReaderDocument(doc, 'key takeaways');
    expect(matches.some((m) => m.sectionId === 'key-points' && m.paragraphIndex === -1)).toBe(true);
  });

  it('highlights every occurrence without shifting positions', () => {
    const segments = highlightSegments('Panic and panic again', 'panic');
    expect(segments.filter((s) => s.match).map((s) => s.text)).toEqual(['Panic', 'panic']);
    expect(segments.map((s) => s.text).join('')).toBe('Panic and panic again');
    const accented = highlightSegments('café calm', 'cafe');
    expect(accented.filter((s) => s.match)[0].text).toBe('café');
  });
});

describe('MCQ rounds', () => {
  it('is deterministic per round and rotates on the next round', () => {
    const doc = resourceToReaderDocument(LEARNING_RESOURCES[0]);
    const a = generateMcqRound(doc, { lang: 'en', round: 0 });
    const b = generateMcqRound(doc, { lang: 'en', round: 0 });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(a.length).toBeLessThanOrEqual(5);
    const next = generateMcqRound(doc, { lang: 'en', round: 1 });
    expect(next.map((q) => q.explanation)).not.toEqual(a.map((q) => q.explanation));
  });

  it('correct answers are real lines from the document; distractors are not', () => {
    const r = LEARNING_RESOURCES[0];
    const doc = resourceToReaderDocument(r);
    for (const q of generateMcqRound(doc, { lang: 'en', round: 2 })) {
      expect(r.keyPoints).toContain(q.options[q.correctIndex]);
      expect(q.explanation).toBe(q.options[q.correctIndex]);
      expect(new Set(q.options).size).toBe(q.options.length);
      q.options.forEach((option, i) => {
        if (i !== q.correctIndex) expect(r.keyPoints).not.toContain(option);
      });
    }
  });

  it('Bangla rounds use the curated Bangla key takeaways', () => {
    const r = LEARNING_RESOURCES[0];
    const doc = resourceToReaderDocument(r);
    for (const q of generateMcqRound(doc, { lang: 'bn', round: 1 })) {
      expect(r.keyPointsBn).toContain(q.options[q.correctIndex]);
    }
  });

  it('Bangla rounds use the curated Bangla summary sentences', () => {
    const doc = resourceToReaderDocument(LEARNING_RESOURCES[0]);
    const questions = generateMcqRound(doc, { lang: 'bn', round: 0 });
    expect(questions.length).toBeGreaterThan(0);
    for (const q of questions) {
      expect(q.question).toMatch(/[\u0980-\u09FF]/);
      expect(q.options[q.correctIndex]).toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('book rounds ask author/why/title from the recommendation data', () => {
    const doc = bookToReaderDocument(BOOK_RECS[3]);
    const questions = generateMcqRound(doc, { lang: 'en' });
    expect(questions).toHaveLength(3);
    const correct = questions.map((q) => q.options[q.correctIndex]);
    expect(correct).toContain(BOOK_RECS[3].author);
    expect(correct).toContain(BOOK_RECS[3].why);
    expect(correct).toContain(BOOK_RECS[3].title);
  });

  it('article rounds only use abstract sentences as correct answers', () => {
    const abstract =
      'Participants reported fewer panic symptoms after the programme ended. ' +
      'Avoidance scores also fell across the twelve week follow up period. ' +
      'The authors note the sample was small and needs replication soon.';
    const doc = articleToReaderDocument(
      {
        id: 'MED:2',
        title: 'Trial',
        authors: '',
        journal: '',
        date: '',
        abstract,
        summary: null,
        url: 'https://pubmed.ncbi.nlm.nih.gov/123/',
        isPreprint: false,
      },
      ['An unrelated sentence about sleep quality in older adults living alone.'],
    );
    const questions = generateMcqRound(doc, { lang: 'en' });
    expect(questions.length).toBeGreaterThan(0);
    for (const q of questions) {
      expect(abstract).toContain(q.options[q.correctIndex]);
    }
  });
});

describe('estimateSectionTime (#476)', () => {
  const section = (en: string[], bn: string[] = []) => ({
    id: 's',
    titleEn: 'S',
    titleBn: 'S',
    paragraphsEn: en,
    paragraphsBn: bn,
  });
  it('empty chapter is zero; very short chapter shows minimum 1', () => {
    expect(estimateSectionTime(section([]), 'en')).toEqual({
      words: 0,
      readMinutes: 0,
      listenMinutes: 0,
    });
    const short = estimateSectionTime(section(['Breathe slowly now.']), 'en');
    expect(short.words).toBe(3);
    expect(short.readMinutes).toBe(1);
    expect(short.listenMinutes).toBe(1);
  });
  it('uses per-language text and rates, EN fallback without Bangla', () => {
    const en360 = section([Array(360).fill('word').join(' ')]);
    expect(estimateSectionTime(en360, 'en').readMinutes).toBe(2);
    expect(estimateSectionTime(en360, 'en').listenMinutes).toBe(2);
    // No Bangla paragraphs: falls back to EN text, BN rates.
    expect(estimateSectionTime(en360, 'bn').words).toBe(360);
    const bn280 = section(['ignored'], [Array(280).fill('শব্দ').join(' ')]);
    expect(estimateSectionTime(bn280, 'bn').readMinutes).toBe(2);
    expect(estimateSectionTime(bn280, 'bn').listenMinutes).toBe(2);
  });
  it('listening estimate accounts for playback rate', () => {
    const s = section([Array(600).fill('word').join(' ')]);
    expect(estimateSectionTime(s, 'en', 1).listenMinutes).toBe(4);
    expect(estimateSectionTime(s, 'en', 2).listenMinutes).toBe(2);
    expect(estimateSectionTime(s, 'en', 0).listenMinutes).toBe(4);
  });
});
