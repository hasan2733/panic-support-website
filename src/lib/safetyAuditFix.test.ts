import { describe, expect, it } from 'vitest';
import {
  prependSafetyBlocks,
  replyLanguagePrompt,
  safetyErrorGuidance,
  safetyStreamingPlaceholder,
} from './chatRequest';
import { CRISIS_SAFETY_BLOCK, MEDICAL_SAFETY_BLOCK } from './crisisDetection';
import {
  buildSafetyPlanPrintHtml,
  buildSafetyPlanText,
} from './safetyPlan';
import { MOTIVATIONAL_NOTES } from '../data/motivationalNotes';
import {
  MOTIVATIONAL_WEB_NOTES,
  SHEIKH_WEB_NOTES,
} from '../data/webNotes';
import { MEDITATIONS } from '../data/meditations';
import { MEDITATIONS_BN } from '../data/meditationsBn';

describe('safety audit deterministic guard', () => {
  it('crisis follow-up after a crisis turn gets the canonical block', () => {
    const out = prependSafetyBlocks(
      'Okay.',
      'yes, tonight',
      'en',
      'I want to kill myself',
    );
    expect(out).toContain(CRISIS_SAFETY_BLOCK.en);
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
  });

  it('physical + crisis shows medical first, then crisis', () => {
    const out = prependSafetyBlocks(
      'Breathe.',
      'I have chest pain and I want to die',
      'en',
    );
    expect(out.startsWith(MEDICAL_SAFETY_BLOCK.en)).toBe(true);
    expect(out.indexOf(MEDICAL_SAFETY_BLOCK.en)).toBeLessThan(
      out.indexOf(CRISIS_SAFETY_BLOCK.en),
    );
  });

  it('streaming placeholder and error guidance carry canonical numbers', () => {
    const stream = safetyStreamingPlaceholder('I want to die', 'bn');
    expect(stream).toContain('999');
    expect(stream).toContain('বিকেল ৩টা');
    const err = safetyErrorGuidance('buke betha, dom nite parchi na', 'en');
    expect(err).toContain('999');
    expect(err.indexOf('999')).toBeLessThan(err.indexOf('09612-119911'));
    expect(safetyStreamingPlaceholder('hello', 'en')).toBe('');
    expect(safetyErrorGuidance('hello', 'en')).toBe('');
  });

  it('reply language prompt pins output to the UI language', () => {
    expect(replyLanguagePrompt('en')).toContain('English');
    expect(replyLanguagePrompt('bn')).toContain('Bangla');
  });
});

describe('safety plan export contacts', () => {
  const plan = { steps: '', contacts: '', emergency: '' };
  const contacts = [
    { name: 'Sister', relation: 'family', phone: '01700000000' },
  ];

  it('empty plan still exports the crisis line and contacts by default', () => {
    const text = buildSafetyPlanText(plan, 'en', { contacts });
    expect(text).toContain('999');
    expect(text).toContain('09612-119911');
    expect(text).toContain('Sister');
    expect(text).toContain('01700000000');
  });

  it('contacts can be omitted explicitly; print html carries numbers', () => {
    const text = buildSafetyPlanText(plan, 'en', {
      contacts,
      includeContacts: false,
    });
    expect(text).not.toContain('01700000000');
    const html = buildSafetyPlanPrintHtml(plan, '2026-12-27', 'bn', {
      contacts,
    });
    expect(html).toContain('01700000000');
    expect(html).toContain('Noto Sans Bengali');
  });
});

describe('Bangla parity data', () => {
  it('every motivational and web note has Bangla label and text', () => {
    for (const note of MOTIVATIONAL_NOTES) {
      expect(note.labelBn, note.id).toBeTruthy();
      expect(note.textBn, note.id).toBeTruthy();
      expect(note.text).not.toContain('false alarm');
    }
    for (const note of [...SHEIKH_WEB_NOTES, ...MOTIVATIONAL_WEB_NOTES]) {
      expect(note.labelBn, note.id).toBeTruthy();
      expect(note.summaryBn, note.id).toBeTruthy();
    }
  });

  it('meditation transcripts carry no absolute reassurance', () => {
    for (const meditation of MEDITATIONS) {
      const text = meditation.transcript.join(' ');
      expect(text).not.toMatch(/you are safe|you are okay|will pass/i);
      const bn = MEDITATIONS_BN[meditation.id];
      expect(bn.transcript.length).toBe(meditation.transcript.length);
      expect(bn.transcript.join(' ')).not.toContain('কেটে যাবে');
    }
  });
});
