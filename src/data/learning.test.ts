import { describe, expect, it } from 'vitest';
import {
  BOOK_RECS,
  LEARNING_RESOURCES,
  articleToReaderDocument,
  bookToReaderDocument,
  generateMcqRound,
  highlightSegments,
  readerPlainText,
  resourceToReaderDocument,
  searchReaderDocument,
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
  it('builds resource sections only from existing summary/key points/reflection', () => {
    const r = LEARNING_RESOURCES[0];
    const doc = resourceToReaderDocument(r);
    expect(doc.sections.map((s) => s.id)).toEqual(['overview', 'key-points', 'reflect']);
    expect(doc.sections[0].paragraphsEn).toEqual(r.summary);
    expect(doc.sections[0].paragraphsBn).toEqual(r.summaryBn);
    expect(doc.sections[1].paragraphsEn).toEqual(r.keyPoints);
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
    expect(withAbstract.sections[0].paragraphsEn.join(' ')).toContain('First finding');
    const without = articleToReaderDocument({ ...base, abstract: null });
    expect(without.sections[0].paragraphsEn[0]).toContain('abstract is unavailable');
    expect(generateMcqRound(without, { lang: 'en' })).toEqual([]);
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
