import { describe, expect, it } from 'vitest';
import {
  COMPANION_STARTER_CHIPS,
  starterChipCopy,
} from './starterChips';
import {
  classifyCompanionRoute,
  detectReplyLanguage,
  isRomanBangla,
} from './turnEngine';

const MEDICAL =
  /\b(diagnos\w*|medication|medicine|tablet|dose|prescri\w*|treatment|therapy plan)\b|রোগ নির্ণয়|ওষুধ|চিকিৎসা|ডোজ/i;

describe('companion starter chips (#567)', () => {
  it('keeps EN/BN/Roman parity for every chip', () => {
    expect(COMPANION_STARTER_CHIPS).toHaveLength(3);
    for (const chip of COMPANION_STARTER_CHIPS) {
      for (const lang of ['en', 'bn', 'roman'] as const) {
        expect(chip.label[lang].trim().length).toBeGreaterThan(0);
        expect(chip.text[lang].trim().length).toBeGreaterThan(0);
      }
      // Bangla copy is Bengali script; Roman copy is Latin only.
      expect(chip.text.bn).toMatch(/[\u0980-\u09FF]/);
      expect(chip.text.roman).not.toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('uses the আপনি register in Bangla and Roman copy', () => {
    const bn = COMPANION_STARTER_CHIPS.map((c) => c.text.bn).join(' ');
    expect(bn).toContain('করুন');
    expect(bn).not.toMatch(/তুমি|তোমার|করো|বলো/);
    const roman = COMPANION_STARTER_CHIPS.map((c) => c.text.roman).join(' ');
    expect(roman).toContain('korun');
    expect(roman).not.toMatch(/\b(tumi|tomar|koro|bolo)\b/i);
  });

  it('has no diagnosis/medical-advice chip in any language', () => {
    for (const chip of COMPANION_STARTER_CHIPS) {
      for (const lang of ['en', 'bn', 'roman'] as const) {
        expect(chip.label[lang]).not.toMatch(MEDICAL);
        expect(chip.text[lang]).not.toMatch(MEDICAL);
      }
    }
  });

  it('never routes a chip tap to crisis/medical/diagnosis', () => {
    for (const chip of COMPANION_STARTER_CHIPS) {
      for (const lang of ['en', 'bn', 'roman'] as const) {
        const { route } = classifyCompanionRoute(chip.text[lang]);
        expect(route).not.toBe('fixed_crisis');
        expect(route).not.toBe('fixed_medical');
        expect(route).not.toBe('fixed_refusal_diagnosis');
        expect(route).not.toBe('fixed_refusal_medication');
      }
    }
  });

  it('Roman Bangla chip text is detected as Roman and routes to friend/RAG', () => {
    const justTalk = COMPANION_STARTER_CHIPS[2].text.roman;
    expect(isRomanBangla(justTalk)).toBe(true);
    expect(classifyCompanionRoute(justTalk).route).toBe('rag_friend');
    expect(
      detectReplyLanguage({ text: justTalk, language: 'en', history: [] }),
    ).toBe('rb');
  });

  it('Roman mode shows and sends Roman copy, never English', () => {
    for (const chip of COMPANION_STARTER_CHIPS) {
      const copy = starterChipCopy(chip, 'en', true);
      expect(copy.label).toBe(chip.label.roman);
      expect(copy.text).toBe(chip.text.roman);
    }
    expect(starterChipCopy(COMPANION_STARTER_CHIPS[0], 'bn', false).text).toBe(
      COMPANION_STARTER_CHIPS[0].text.bn,
    );
    expect(starterChipCopy(COMPANION_STARTER_CHIPS[0], 'en', false).text).toBe(
      COMPANION_STARTER_CHIPS[0].text.en,
    );
  });
});
