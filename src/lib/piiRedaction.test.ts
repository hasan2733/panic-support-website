import { describe, expect, it } from 'vitest';
import { findSelfIntroducedNames, redactPiiForProvider } from './piiRedaction';

// Obviously fake canaries: if any of these strings reaches a provider
// payload, redaction has failed.
const CANARY_NAME = 'Zorina Canaryperson';
const CANARY_EMAIL = 'zorina.canary@example.invalid';
const CANARY_PHONE = '01712-345678';
const CANARY_PASSWORD = 'canary-pass-123';
const CANARY_OTP = '246810';
const CANARY_ID = 'CANARY12345';

describe('protected safety numbers', () => {
  it.each([
    'call 999 first',
    '৯৯৯-এ কল করুন',
    'Kaan Pete Roi 09612-119911, daily 3pm-3am',
    '09612119911',
    '09612 119 911',
    '09612-119-911',
    '+8809612119911',
    '+880 9612-119911',
    '880 9612 119911',
    '00880 9612-119911',
    'কান পেতে রই ০৯৬১২-১১৯৯১১',
    '০৯৬১২১১৯৯১১',
  ])('preserves %s byte-for-byte', (text) => {
    expect(redactPiiForProvider(text)).toBe(text);
  });

  it('keeps protected numbers even in labelled phone/OTP contexts', () => {
    const text = 'my number is 09612-119911, emergency is 999, otp is 999';
    expect(redactPiiForProvider(text)).toBe(text);
  });

  it('does not treat a year or a longer run as the emergency number', () => {
    expect(redactPiiForProvider('in 1999 I was 9999 taka short')).toBe(
      'in 1999 I was 9999 taka short',
    );
  });

  it('redacts other hotline-shaped numbers while keeping Kaan Pete Roi', () => {
    const out = redactPiiForProvider(
      'call 09611-123456 or Kaan Pete Roi 09612-119911 or 999',
    );
    expect(out).not.toContain('09611');
    expect(out).toContain('09612-119911');
    expect(out).toContain('999');
  });

  it('cannot be forged with private-use placeholder characters', () => {
    const out = redactPiiForProvider('token \ue0000\ue001 here');
    expect(out).not.toContain('999');
    expect(out).not.toContain('\ue000');
  });
});

describe('email and phone redaction', () => {
  it('redacts emails, including plus-addressing and subdomains', () => {
    const out = redactPiiForProvider(
      `mail ${CANARY_EMAIL} or zorina+canary@sub.example.co.uk.`,
    );
    expect(out).not.toContain('zorina');
    expect(out).not.toContain('@');
    expect(out).toContain('[email removed]');
    expect(out.endsWith('.')).toBe(true);
  });

  it('redacts a labelled obfuscated email', () => {
    const out = redactPiiForProvider('email is zorina at gmail dot com');
    expect(out).not.toContain('zorina');
    expect(out).toContain('[email removed]');
  });

  it.each([
    CANARY_PHONE,
    '01712345678',
    '01712 345 678',
    '0171 234 5678',
    '+880 1712-345678',
    '00880 1712 345678',
    '8801712345678',
    '০১৭১২৩৪৫৬৭৮',
    '০১৭১২-৩৪৫৬৭৮',
    '0 1 7 1 2 3 4 5 6 7 8',
    '+1 415 555 0132',
    '+44 20 7946 0958',
    '+91 98765 43210',
    '(415) 555-0132',
    '415-555-0132',
    '02-9612345',
    '031-123456',
  ])('redacts phone %s', (phone) => {
    const out = redactPiiForProvider(`reach me: ${phone} please`);
    expect(out).not.toContain(phone);
    expect(out).toContain('[phone removed]');
  });

  it('redacts labelled numbers in EN, BN and Roman Bangla', () => {
    for (const text of [
      'my number is 1234567',
      'bkash number 01712345678',
      'call me at 01912345678',
      'আমার মোবাইল নম্বর ০১৯১২৩৪৫৬৭৮',
      'নম্বরটি 1234567',
      'amar number 01812 345 678',
    ]) {
      const out = redactPiiForProvider(text);
      expect(out, text).toContain('[phone removed]');
      expect(out, text).not.toMatch(/[0-9\u09e6-\u09ef]{7,}/);
    }
  });

  it('keeps a labelled scale value that is not a phone number', () => {
    expect(redactPiiForProvider('my panic number is 8 today')).toBe(
      'my panic number is 8 today',
    );
  });
});

describe('labelled secrets and IDs', () => {
  it('redacts labelled password, OTP, PIN and student ID', () => {
    const out = redactPiiForProvider(
      `my password is ${CANARY_PASSWORD}, OTP is ${CANARY_OTP}, ` +
        `PIN 1357, student id ${CANARY_ID}`,
    );
    for (const canary of [CANARY_PASSWORD, CANARY_OTP, '1357', CANARY_ID]) {
      expect(out).not.toContain(canary);
    }
    expect(out).toContain('[password removed]');
    expect(out).toContain('[code removed]');
    expect(out).toContain('[id removed]');
  });

  it('redacts BN and Roman Bangla labelled secrets', () => {
    const out = redactPiiForProvider(
      'আমার পাসওয়ার্ড canary123, ওটিপি ২৪৬৮১০, কোডটি হলো 135790, ' +
        'amar password holo canary456, otp holo 246810',
    );
    expect(out).not.toContain('canary123');
    expect(out).not.toContain('২৪৬৮১০');
    expect(out).not.toContain('135790');
    expect(out).not.toContain('canary456');
    expect(out).not.toContain('246810');
  });

  it('redacts a quoted password phrase and a reverse OTP', () => {
    expect(redactPiiForProvider('my password is "canary pass phrase" ok')).toBe(
      'my password is "[password removed]" ok',
    );
    expect(redactPiiForProvider('246810 is my OTP')).toBe(
      '[code removed] is my OTP',
    );
    expect(redactPiiForProvider('OTP: 1 2 3 4 5 6')).toBe(
      'OTP: [code removed]',
    );
  });

  it('redacts labelled IDs with spaced groups, usernames and passports', () => {
    const out = redactPiiForProvider(
      'NID 1990 123456 7890, username: canary_user99, ' +
        'passport number AB1234567, আইডি নম্বর 12345',
    );
    expect(out).not.toContain('1990 123456');
    expect(out).not.toContain('canary_user99');
    expect(out).not.toContain('AB1234567');
    expect(out).not.toContain('12345');
  });

  it('redacts card-shaped and very long digit runs', () => {
    const out = redactPiiForProvider(
      'card 4111 1111 1111 1111, account 19901234567890123',
    );
    expect(out).not.toContain('4111');
    expect(out).not.toContain('19901234567890123');
    expect(out).toContain('[id removed]');
  });

  it('redacts a labelled API key and a pasted sk- key', () => {
    const out = redactPiiForProvider(
      'my api key is canarykey123456 and sk-or-canarycanarycanary1',
    );
    expect(out).not.toContain('canarykey123456');
    expect(out).not.toContain('sk-or-');
  });

  it('does not redact labels that disclose nothing', () => {
    const text =
      'my password is wrong, the pin is on the map, my id is required';
    expect(redactPiiForProvider(text)).toBe(text);
  });
});

describe('self-introduction names and the alias pass', () => {
  it.each([
    `My name is ${CANARY_NAME}, I feel anxious`,
    `my name is zorina canaryperson and I live in Dhaka`,
    `I am ${CANARY_NAME} and I live in Dhaka`,
    `call me Zorina, please`,
    `name: zorina canaryperson, age 25`,
    `amar nam zorina canaryperson, khub bhoy lagche`,
    `ami zorina, amar khub bhoy lagche`,
    `আমার নাম রহিম উদ্দিন, আমি উদ্বিগ্ন`,
    `আমি রহিম, আমার ভয় লাগছে`,
    `আমাকে রহিম বলে ডাকুন`,
  ])('redacts the introduced name in: %s', (text) => {
    const out = redactPiiForProvider(text);
    expect(out.toLowerCase()).not.toContain('zorina');
    expect(out.toLowerCase()).not.toContain('canaryperson');
    expect(out).not.toContain('রহিম');
    expect(out).toContain('[name removed]');
  });

  it('redacts later bare mentions, including assistant echoes', () => {
    const names = findSelfIntroducedNames([`My name is ${CANARY_NAME}`]);
    expect(names).toEqual([CANARY_NAME]);
    expect(redactPiiForProvider('Zorina feels scared today', names)).toBe(
      '[name removed] feels scared today',
    );
    expect(
      redactPiiForProvider('Hello Zorina, grounding can help', names),
    ).toBe('Hello [name removed], grounding can help');
    expect(redactPiiForProvider('zorina called again', names)).toBe(
      '[name removed] called again',
    );
  });

  it('redacts Bangla name mentions with suffixes kept', () => {
    const names = findSelfIntroducedNames(['আমার নাম রহিম উদ্দিন']);
    const out = redactPiiForProvider('রহিমকে কল করুন, রহিমের বাসা', names);
    expect(out).not.toContain('রহিম');
    expect(out).toContain('[name removed]কে');
    expect(out).toContain('[name removed]ের');
  });

  it('only matches a common-word name capitalised as a lone alias', () => {
    const out = redactPiiForProvider(
      'My name is Hope Rahman. hope helps me, Hope called.',
    );
    expect(out).toContain('hope helps me');
    expect(out).not.toContain('Hope called');
    expect(out).not.toContain('Rahman');
  });

  it.each([
    'I am scared',
    'I am anxious and tired',
    'I am Bangladeshi',
    'I am a student',
    'ami bhalo achi',
    'ami class e jai',
    'ami khub osthir',
    'আমি ভয় পাচ্ছি',
    'আমি ঢাকায় থাকি',
    'আমি ছাত্র',
    'call me at home',
    'call me please',
  ])('preserves non-name self-description: %s', (text) => {
    expect(redactPiiForProvider(text)).toBe(text);
    expect(findSelfIntroducedNames([text])).toEqual([]);
  });

  it('leaves third-person names alone (labelled self-intro scope)', () => {
    const text = 'my brother Rahim called, Rahim is kind';
    expect(redactPiiForProvider(text)).toBe(text);
  });
});

describe('house-level address', () => {
  it.each([
    'House 99, Road 88, Block C, Banani, Dhaka 1213',
    'Flat 4B, Sunrise Apartment, Banani, Dhaka',
    'basha no 12, road 5, dhanmondi, dhaka',
    'বাসা নং ১২, রোড ৫, ধানমন্ডি, ঢাকা',
    '12/3 Mirpur Road, Dhaka',
    'House-12, Road#5, Dhanmondi',
  ])('redacts the exact part, keeps area/city: %s', (text) => {
    const out = redactPiiForProvider(text);
    expect(out).toContain('[address removed]');
    expect(out).not.toMatch(
      /House 99|Road 88|Flat 4B|basha no 12|বাসা নং ১২|12\/3/,
    );
    expect(out.toLowerCase()).toMatch(/banani|dhanmondi|ধানমন্ডি|dhaka|ঢাকা/);
  });

  it('redacts labelled addresses segment by segment', () => {
    expect(
      redactPiiForProvider(
        'My address is House 99, Road 88, Block C, Banani, Dhaka 1213',
      ),
    ).toBe('My address is [address removed], Banani, Dhaka 1213');
    expect(
      redactPiiForProvider('ঠিকানা: বাসা ১২, রোড ৫, ব্লক সি, বনানী, ঢাকা'),
    ).toBe('ঠিকানা: [address removed], বনানী, ঢাকা');
    expect(redactPiiForProvider('I live at 12 Green Road, Dhaka')).toBe(
      'I live at [address removed], Dhaka',
    );
  });

  it.each([
    'I live in Dhanmondi, Dhaka',
    'my address is Dhanmondi, Dhaka',
    'Mirpur Road, Dhaka',
    'Block C, Banani',
    'Sector 7, Uttara',
    'my house in Dhaka is small',
    'flat in Banani is expensive',
    'the road to recovery is long',
    'room 101, class 10',
    'Please address the problem',
  ])('preserves area-only / non-address text: %s', (text) => {
    expect(redactPiiForProvider(text)).toBe(text);
  });
});

describe('preserved supportive content', () => {
  it.each([
    'grounding 5-4-3-2-1, breathe 4 in and 6 out, box breathing 4-4-4-4',
    'count 1 2 3 4 5 6 7 8 9 10 slowly',
    'anxiety 8/10, mood 3 out of 10, scale 0-10',
    'on 29/12/2026 and 2026-12-29 and 12-29-2026',
    'I paid 1,500 taka and $250.50, amount +1000000 taka',
    'dose 0.5 mg, weight 70 kg, I am 25 years old',
    'daily 3pm-3am, helpline 16263, year 1999',
    'I am scared and I live in Dhanmondi, Dhaka',
  ])('preserves: %s', (text) => {
    expect(redactPiiForProvider(text)).toBe(text);
  });

  it('is idempotent on a composite payload', () => {
    const text =
      `My name is ${CANARY_NAME}, email ${CANARY_EMAIL}, ` +
      `phone ${CANARY_PHONE}, password is ${CANARY_PASSWORD}, ` +
      'House 99, Road 88, Banani, Dhaka. Call 999 or 09612-119911.';
    const once = redactPiiForProvider(text);
    expect(redactPiiForProvider(once)).toBe(once);
    for (const canary of [
      'Zorina',
      'Canaryperson',
      CANARY_EMAIL,
      CANARY_PHONE,
      CANARY_PASSWORD,
      'House 99',
    ]) {
      expect(once).not.toContain(canary);
    }
    expect(once).toContain('999');
    expect(once).toContain('09612-119911');
    expect(once).toContain('Banani, Dhaka');
  });

  it('handles empty and whitespace text', () => {
    expect(redactPiiForProvider('')).toBe('');
    expect(redactPiiForProvider('  ')).toBe('  ');
  });
});
