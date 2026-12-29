import { describe, expect, it } from 'vitest';
import { MEDITATIONS } from '../data/meditations';
import { activeCueIndex } from '../components/PracticeStudio';
import { generateLocalCbtReply } from './localCbtCoach';
import { pickTimedItem, timeWindowLabel } from './timedQuotes';
import {
  buildSupportMessage,
  cleanTelNumber,
  cleanWhatsAppDigits,
  parseLegacyContactsText,
  sanitizeTrustedContacts,
} from './trustedContacts';
import { sanitizeSupportMessages } from './supportMessages';

describe('Guided meditation audio & transcript sync', () => {
  it('every meditation has strictly increasing cues matching its transcript length', () => {
    for (const m of MEDITATIONS) {
      expect(m.cues.length).toBe(m.transcript.length);
      expect(m.cues[0]).toBe(0);
      for (let i = 1; i < m.cues.length; i += 1) {
        expect(m.cues[i]).toBeGreaterThan(m.cues[i - 1]);
      }
      expect(m.cues[m.cues.length - 1]).toBeLessThan(m.durationSeconds);
    }
  });

  it('activeCueIndex returns the right paragraph for timestamps', () => {
    const cues = MEDITATIONS[0].cues;
    expect(activeCueIndex(cues, 0)).toBe(0);
    expect(activeCueIndex(cues, cues[3])).toBe(3);
    expect(activeCueIndex(cues, cues[3] + 1)).toBe(3);
    expect(activeCueIndex(cues, 999)).toBe(cues.length - 1);
  });
});

describe('Local CBT coach fallback', () => {
  it('handles panic, depression, religious boundaries, and crisis safely', () => {
    expect(generateLocalCbtReply('My heart is racing and I feel panic')).toContain('4 seconds');
    expect(generateLocalCbtReply('I feel depressed and exhausted today')).toContain('Depression and exhaustion');
    expect(generateLocalCbtReply('My depression makes me have no energy')).toContain('Quick Check-in');
    expect(generateLocalCbtReply('Give me a Quran ayah')).toContain('Faith Corner');
    expect(generateLocalCbtReply('I want to hurt myself')).toContain('Call 999 first');
  });

  it('answers crisis messages 999 first, in the UI language', () => {
    const bn = generateLocalCbtReply('আমি আর বাঁচতে চাই না', {
      language: 'bn',
    });
    expect(bn).toContain('999');
    expect(bn.indexOf('999')).toBeLessThan(bn.indexOf('09612-119911'));
    expect(bn).toContain('বিকেল ৩টা');
    // Roman Bangla input in a Bangla UI replies in Bangla script.
    const roman = generateLocalCbtReply('ami morte chai', {
      language: 'bn',
    });
    expect(roman).toContain('999');
    expect(roman).toContain('বিকেল ৩টা');
    expect(
      generateLocalCbtReply('nijeke shesh kore dite chai'),
    ).toContain('Call 999 first');
  });

  it('does not treat past or negated feelings as a present crisis', () => {
    expect(generateLocalCbtReply('আগে মরে যেতে চাইতাম, এখন আর চাই না')).not.toContain('999');
    expect(generateLocalCbtReply('age morte chaitam, ekhon ar chai na')).not.toContain('999');
    expect(generateLocalCbtReply('I used to want to die, but not anymore')).not.toContain('999');
    expect(generateLocalCbtReply('আত্মহত্যা নিয়ে একটা লেখা পড়ছিলাম')).not.toContain('999');
  });
});

describe('Timed quote rotation', () => {
  it('rotates across hourly slots and labels time windows', () => {
    const items = ['A', 'B', 'C'] as const;
    const t0 = 0;
    const t1 = 3_600_000;
    const t2 = 2 * 3_600_000;
    expect(pickTimedItem(items, 0, t0)).toBe('A');
    expect(pickTimedItem(items, 0, t1)).toBe('B');
    expect(pickTimedItem(items, 0, t2)).toBe('C');
    expect(pickTimedItem(items, 1, t0)).toBe('B');

    expect(timeWindowLabel(new Date('2026-12-10T09:00:00'))).toBe('Morning reflection');
    expect(timeWindowLabel(new Date('2026-12-10T14:00:00'))).toBe('Afternoon reflection');
    expect(timeWindowLabel(new Date('2026-12-10T19:00:00'))).toBe('Evening reflection');
    expect(timeWindowLabel(new Date('2026-12-10T23:00:00'))).toBe('Night reflection');
  });
});

describe('Trusted contacts helpers', () => {
  it('normalizes phone numbers and builds support messages without requiring GPS', () => {
    expect(cleanTelNumber('+880 1711-000000')).toBe('+8801711000000');
    expect(cleanWhatsAppDigits('+880 1711-000000')).toBe('8801711000000');
    expect(cleanTelNumber('123')).toBe('');
    expect(cleanTelNumber('+৮৮০ ১৭১১-০০০০০০')).toBe('+8801711000000');
    expect(cleanWhatsAppDigits('০১৭১১০০০০০০')).toBe('01711000000');

    const legacy = parseLegacyContactsText('Mom <mom@example.com>\ninvalid\nfriend@example.com');
    expect(legacy).toHaveLength(2);
    expect(legacy[0].name).toBe('Mom');
    expect(legacy[0].email).toBe('mom@example.com');

    const msgNoGps = buildSupportMessage({
      senderName: 'Abid',
      templateLabel: 'Panic wave',
      symptoms: ['Racing heart'],
      note: 'Please call me',
      location: null,
    });
    expect(msgNoGps).toContain('Abid reached out (Panic wave)');
    expect(msgNoGps).toContain('Racing heart');
    expect(msgNoGps).not.toContain('maps/search');

    const cleaned = sanitizeTrustedContacts([
      {
        id: 'c-1',
        name: '  Mother ',
        relation: '',
        phone: ' +8801747470294 ',
        email: undefined,
        message: '  Call me when free  ',
      },
      { id: 'c-2', name: '   ', phone: '12345' },
    ]);
    expect(cleaned).toEqual([
      {
        id: 'c-1',
        name: 'Mother',
        phone: '+8801747470294',
        message: 'Call me when free',
      },
    ]);
    expect('email' in cleaned[0]).toBe(false);
    expect('relation' in cleaned[0]).toBe(false);

    const cleanMsgs = sanitizeSupportMessages([
      { id: 'm1', label: '', text: '  Stay on call with me please  ' },
      { id: 'm2', label: 'Empty', text: '   ' },
    ]);
    expect(cleanMsgs).toEqual([
      { id: 'm1', label: 'Message 1', text: 'Stay on call with me please' },
    ]);
  });
});
