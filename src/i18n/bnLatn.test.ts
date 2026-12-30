import { describe, expect, it } from 'vitest';
import {
  TR_OVERRIDES,
  WORDS,
  createRomanResolver,
  romanize,
  romanizeWord,
} from './bnLatn';

describe('Roman Bangla transliteration (#487)', () => {
  it('romanises the example phrase the way people type', () => {
    expect(romanize('এখন আস্তে আস্তে শ্বাস নিন')).toBe(
      'ekhon aste aste shash nin',
    );
  });

  it('handles conjuncts, inherent vowels and final consonants', () => {
    expect(romanizeWord('করুন')).toBe('korun');
    expect(romanizeWord('চেষ্টা')).toBe('cheshta');
    expect(romanizeWord('হয়েছে')).toBe('hoyeche');
    expect(romanizeWord('আবার')).toBe('abar');
  });

  it('maps য় / ড় / ঢ় and Bengali digits correctly', () => {
    expect(romanizeWord('হয়')).toBe('hoy');
    expect(romanizeWord('পড়া')).toBe('pora');
    expect(romanize('৩টা')).toBe('3ta');
  });

  it('keeps Latin text, digits, punctuation and placeholders untouched', () => {
    expect(romanize('Kasakh 999 {name} 09612-119911')).toBe(
      'Kasakh 999 {name} 09612-119911',
    );
    expect(romanize('আমার নাম Rahim।')).toBe('amar nam Rahim.');
  });

  it('keeps the glossary spellings consistent', () => {
    expect(WORDS['প্যানিক']).toBe('panic');
    expect(WORDS['শ্বাস']).toBe('shash');
    expect(WORDS['মন']).toBe('mon');
    expect(WORDS['সাহায্য']).toBe('sahajjo');
    expect(WORDS['জরুরি']).toBe('joruri');
    expect(romanize('প্যানিক ও শ্বাস')).toBe('panic o shash');
  });

  it('keeps crisis copy exact: 999, Kaan Pete Roi number and hours', () => {
    const pill = TR_OVERRIDES['কান পেতে রই 09612-119911 · প্রতিদিন বিকেল ৩টা–রাত ৩টা'];
    expect(pill).toBe('Kaan Pete Roi 09612-119911 · daily 3pm–3am');
    expect(pill).toContain('09612-119911');
    expect(pill).toContain('3pm–3am');
    expect(pill).not.toMatch(/\b24\/7\b/);
    expect(pill).not.toMatch(/\bfree\b/i);

    const aria =
      TR_OVERRIDES[
        'কান পেতে রই 09612-119911-এ কল করুন (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)'
      ];
    expect(aria).toContain('not 24/7');
    expect(aria).toContain('normal call charge');
    expect(aria).not.toMatch(/\bfree\b/i);

    expect(TR_OVERRIDES['999-এ কল করুন']).toBe('Call 999');
    expect(TR_OVERRIDES['999-এ কল']).toBe('Call 999');
  });

  it('reads nukta letters naturally (ড়/য়), not as ড/য', () => {
    expect(romanize('পড়ে শোনান')).toBe('pore shonan');
    expect(romanize('দয়া করে')).toBe('doya kore');
    expect(romanize('বড়')).toBe('bor');
    expect(romanize('লাগবে')).toBe('lagbe');
    expect(romanize('ভাবনার জার্নালের জন্য')).toBe('bhabnar journaler jonno');
    expect(romanize('এই ডিভাইস')).toBe('ei device');
    expect(romanize('সান্ত্বনা ও আত্মবিশ্বাস')).toBe('shantona o atmobishwas');
    expect(romanize('থাকবে')).toBe('thakbe');
  });

  it('keeps the helpline brand exact inside longer crisis sentences', () => {
    const body = romanize(
      'সরাসরি বিপদে প্রথমে ৯৯৯-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা-রাত ৩টা',
    );
    expect(body).toContain('999-e call korun (free, 24 ghonta)');
    expect(body).toContain('Kaan Pete Roi 09612-119911');
    expect(body).not.toContain('kan pete roi');
  });
});

describe('Roman resolver (#487)', () => {
  const resolver = createRomanResolver();

  it('romanises core dictionary keys but not out-of-scope keys', () => {
    // nav.home is a core key.
    expect(resolver.translateKey('nav.home', 'হোম', 'Home')).toBe('home');
    // An admin-only key is deliberately out of scope → undefined (bn fallback).
    expect(
      resolver.translateKey(
        'admin.statThoughts' as never,
        'ভাবনা / CBT এন্ট্রি',
        'Thought / CBT entries',
      ),
    ).toBeUndefined();
  });

  it('falls back to English when the Bangla source is empty', () => {
    expect(resolver.translateKey('nav.home', '', 'Home')).toBeUndefined();
    expect(resolver.translateTr('Home', '')).toBe('Home');
  });

  it('uses overrides for inline tr pairs, then transliteration', () => {
    expect(
      resolver.translateTr('Kaan Pete Roi', 'কান পেতে রই'),
    ).toBe('Kaan Pete Roi');
    expect(resolver.translateTr('Breathe slowly', 'আস্তে শ্বাস নিন')).toBe(
      'aste shash nin',
    );
  });
});
