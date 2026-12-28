import { describe, expect, it } from 'vitest';
import {
  MOTIVATIONAL_NOTES,
  motivationalNoteLabel,
  motivationalNoteText,
} from './motivationalNotes';

describe('motivational notes Bangla (P1-4)', () => {
  it('every note has Bangla label and text', () => {
    for (const note of MOTIVATIONAL_NOTES) {
      expect(note.labelBn, note.id).toMatch(/[\u0980-\u09FF]/);
      expect(note.textBn, note.id).toMatch(/[\u0980-\u09FF]/);
      expect(note.textBn).not.toBe(note.text);
    }
  });
  it('helpers pick Bangla in bn mode and fall back for admin notes', () => {
    const note = MOTIVATIONAL_NOTES[0];
    expect(motivationalNoteLabel(note, 'bn')).toBe(note.labelBn);
    expect(motivationalNoteText(note, 'bn')).toBe(note.textBn);
    expect(motivationalNoteText(note, 'en')).toBe(note.text);
    expect(motivationalNoteText({ text: 'Admin note' }, 'bn')).toBe(
      'Admin note',
    );
  });
});
