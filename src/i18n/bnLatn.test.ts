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


  it('fixes the review worst-words: য-ফলা, suffixes, schwa, loanwords', () => {
    const cases: Record<string, string> = {
      'প্যানিকের': 'panicer',
      'ব্যথা': 'byatha',
      'লাগলে': 'lagle',
      'লাগতে': 'lagte',
      'এখনই': 'ekhoni',
      'ব্যাটারি': 'battery',
      'স্বাগতম': 'shagotom',
      'অ্যাপটি': 'app-ti',
      'জায়গায়': 'jaygay',
      'তথ্য': 'tottho',
      'পূর্ণ': 'purno',
      'ইন্টারঅ্যাক্টিভ': 'interactive',
      'চলুন': 'cholun',
      'আরামদায়ক': 'aramdayok',
      'অস্বস্তি': 'oshosti',
      'শ্বাসকষ্ট': 'shashkoshto',
      'সম্পাদনা': 'shompadona',
      'বিশ্বস্ত': 'bishwosto',
      'সান্ত্বনা': 'shantona',
      'মধ্যে': 'moddhe',
      'বাক্য': 'bakko',
      'বিদ্যা': 'bidda',
      'সন্ধ্যা': 'sondhya',
      'ব্যবহারকারী': 'byaboharkari',
      'চারপাশে': 'charpashe',
      'হালনাগাদ': 'halnagad',
      'করছেন': 'korchen',
      'দেখতে': 'dekhte',
      'আসছে': 'ashche',
      'হলে': 'hole',
      'বলে': 'bole',
      'প্রিয়': 'priyo',
      'অ্যাকাউন্টে': 'account-e',
      'মন্তব্য': 'montobbo',
      'ব্যক্তিগত': 'byaktigoto',
    };
    for (const [bn, roman] of Object.entries(cases)) {
      expect(romanize(bn), bn).toBe(roman);
    }
    expect(romanize('বুকে ব্যথা')).toBe('buke byatha');
  });

  it('reads crisis, check-in and settings strings as typed Roman Bangla', () => {
    expect(
      romanize(
        'সরাসরি বিপদে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা খোলা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।',
      ),
    ).toBe(
      'sorasori bipode prothome 999-e call korun (free, 24 ghonta). Kaan Pete Roi 09612-119911 protidin bikel 3ta–rat 3ta khola (24 ghonta noy; shadharon call charge lagte pare).',
    );
    expect(
      romanize('বুকে ব্যথা বা শ্বাসকষ্টে জরুরি চিকিৎসা লাগতে পারে।'),
    ).toBe('buke byatha ba shashkoshte joruri chikitsha lagte pare.');
    expect(
      romanize('আজকের চেক-ইনে প্রায় দুই মিনিট লাগে, যখন প্রস্তুত হন।'),
    ).toBe('ajker check-ine pray dui minute lage, jokhon prostut hon.');
    expect(romanize('থিম, বিশ্বস্ত মানুষের নম্বর, API কী ও ডেটা এক্সপোর্ট।')).toBe(
      'theme, bishwosto manusher nombor, API ki o data export.',
    );
  });

  it('samples companion and community strings (tr() is app-wide)', () => {
    expect(
      romanize('আমি জয়া, আপনার সঙ্গী। এখন আস্তে আস্তে শ্বাস নিন, আমি এখানেই আছি।'),
    ).toBe('ami joya, apnar shongi. ekhon aste aste shash nin, ami ekhanei achi.');
    expect(
      romanize('কমিউনিটিতে পোস্ট করতে সাইন ইন করুন। মন্তব্য ও তথ্য যাচাই করে দেখুন।'),
    ).toBe('communityte post korte sign in korun. montobbo o tottho jachai kore dekhun.');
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
