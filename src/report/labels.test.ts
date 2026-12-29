import { describe, expect, it } from 'vitest';
import {
  classificationLabel,
  formatReportDate,
  dramaRoleLabel,
  moodLabel,
  practiceKindLabel,
  sleepQualityLabel,
  subkindLabel,
  techniqueLabel,
} from './labels';
import { localizeThoughtNoteText, thoughtRecordToNote } from './allData';

describe('report BN display labels (stored values unchanged)', () => {
  it('maps raw enums in Bangla and leaves English untouched', () => {
    expect(classificationLabel('yes', 'bn')).toBe('হ্যাঁ (প্যানিক)');
    expect(classificationLabel('no', 'bn')).toBe('না');
    expect(classificationLabel('unsure', 'bn')).toBe('নিশ্চিত নই');
    expect(classificationLabel('yes', 'en')).toBe('yes');
    expect(dramaRoleLabel('victim', 'bn')).toBe('ভিকটিম');
    expect(dramaRoleLabel('adult', 'bn')).toBe('প্রাপ্তবয়স্ক');
    expect(practiceKindLabel('small-step', 'bn')).toBe('ছোট পদক্ষেপ');
    expect(moodLabel('low', 'bn')).toBe('মন ভালো নেই');
    expect(sleepQualityLabel('great', 'bn')).toBe('খুব ভালো');
    expect(subkindLabel('gratitude', 'bn')).toBe('কৃতজ্ঞতা');
    expect(subkindLabel('weekly', 'bn')).toBe('সাপ্তাহিক');
    expect(techniqueLabel('box-breathing', 'en')).toBe('Box breathing');
    expect(techniqueLabel('box-breathing', 'bn')).toBe('বক্স শ্বাস');
    expect(techniqueLabel('unknown-id', 'bn')).toBe('unknown-id');
  });

  it('localizes thought-record field labels only', () => {
    const note = thoughtRecordToNote(
      {
        situation: 'Situation: at home',
        automaticThought: 'I will faint',
        evidenceFor: '',
        evidenceAgainst: 'never fainted',
        alternativeThought: '',
        balancedResponse: '',
        nextAction: 'sit down',
        createdAt: Date.UTC(2026, 11, 20),
      },
      'bn',
    );
    expect(note.text).toContain('পরিস্থিতি: Situation: at home');
    expect(note.text).toContain('স্বয়ংক্রিয় ভাবনা: I will faint');
    expect(note.text).toContain('বিপক্ষে প্রমাণ: never fainted');
    expect(note.text).toContain('পরবর্তী পদক্ষেপ: sit down');

    const enBuilt = 'Situation: bus · Thought: Next: panic · Next: breathe';
    expect(localizeThoughtNoteText(enBuilt, 'bn')).toBe(
      'পরিস্থিতি: bus · ভাবনা: Next: panic · পরের ধাপ: breathe',
    );
    expect(localizeThoughtNoteText(enBuilt, 'en')).toBe(enBuilt);
  });
});

describe('formatReportDate (#291)', () => {
  it('formats en-GB for English and bn-BD for Bangla', () => {
    expect(formatReportDate('2026-12-24', 'en')).toBe('24 Dec 2026');
    const bn = formatReportDate('2026-12-24', 'bn');
    expect(bn).not.toBe('2026-12-24');
    expect(bn).toContain('২০২৬');
  });
  it('never shifts the calendar day and passes through non-ISO values', () => {
    expect(formatReportDate('2026-01-01', 'en')).toBe('1 Jan 2026');
    expect(formatReportDate('2026-12', 'en')).toBe('2026-12');
    expect(formatReportDate('2026-02-30', 'en')).toBe('2026-02-30');
    expect(formatReportDate('', 'bn')).toBe('');
  });
});
