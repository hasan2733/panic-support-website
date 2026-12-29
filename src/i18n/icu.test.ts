import { describe, expect, it } from 'vitest';
import { formatMessage } from './icu';

describe('ICU MessageFormat subset (#385)', () => {
  it('interpolates plain variables verbatim without altering existing copy', () => {
    expect(formatMessage('Tap {done}/{total}', { done: 2, total: 5 }, 'en')).toBe(
      'Tap 2/5',
    );
    expect(formatMessage('ট্যাপ ({done}/{total})', { done: 2, total: 5 }, 'bn')).toBe(
      'ট্যাপ (2/5)',
    );
    expect(formatMessage('No vars here', { count: 3 }, 'en')).toBe('No vars here');
    expect(formatMessage('Missing {unknown}', {}, 'en')).toBe('Missing {unknown}');
  });

  it('handles plural 0 / 1 / many in English and Bangla (with Bengali # digits)', () => {
    const enTpl =
      '{count, plural, =0 {No notes yet} one {# note saved} other {# notes saved}}';
    const bnTpl =
      '{count, plural, =0 {এখনো কোনো নোট নেই} one {#টি নোট সংরক্ষিত} other {#টি নোট সংরক্ষিত}}';

    expect(formatMessage(enTpl, { count: 0 }, 'en')).toBe('No notes yet');
    expect(formatMessage(enTpl, { count: 1 }, 'en')).toBe('1 note saved');
    expect(formatMessage(enTpl, { count: 5 }, 'en')).toBe('5 notes saved');

    // bn-BD CLDR maps 0 to 'one'; explicit =0 handles zero properly.
    expect(formatMessage(bnTpl, { count: 0 }, 'bn')).toBe('এখনো কোনো নোট নেই');
    expect(formatMessage(bnTpl, { count: 1 }, 'bn')).toBe('১টি নোট সংরক্ষিত');
    expect(formatMessage(bnTpl, { count: 12 }, 'bn')).toBe('১২টি নোট সংরক্ষিত');
  });

  it('formats large and fractional # with Bangla digits and grouping (#410)', () => {
    const tpl = '{count, plural, one {one:#} other {other:#}}';

    expect(formatMessage(tpl, { count: 1234567 }, 'en')).toBe(
      'other:1,234,567',
    );
    // bn-BD uses lakh-style grouping, not just Bengali digit substitution.
    expect(formatMessage(tpl, { count: 1234567 }, 'bn')).toBe(
      'other:১২,৩৪,৫৬৭',
    );
    expect(formatMessage(tpl, { count: 1234567890 }, 'bn')).toBe(
      'other:১,২৩,৪৫,৬৭,৮৯০',
    );
    expect(formatMessage(tpl, { count: 1234567890 }, 'bn')).not.toMatch(
      /[0-9]/,
    );
    expect(formatMessage(tpl, { count: 1.5 }, 'bn')).toBe('other:১.৫');
    expect(formatMessage(tpl, { count: 1234.5 }, 'bn')).toBe('other:১,২৩৪.৫');
  });

  it('follows bn-BD CLDR one category and exact-match precedence (#410)', () => {
    const tpl = '{count, plural, one {one:#} other {other:#}}';

    // Without =0, bn-BD CLDR puts 0 and 0.5 in 'one'; en-GB puts 0 in 'other'.
    expect(formatMessage(tpl, { count: 0 }, 'bn')).toBe('one:০');
    expect(formatMessage(tpl, { count: 0.5 }, 'bn')).toBe('one:০.৫');
    expect(formatMessage(tpl, { count: 2 }, 'bn')).toBe('other:২');
    expect(formatMessage(tpl, { count: 0 }, 'en')).toBe('other:0');

    const exact =
      '{count, plural, =0 {zero:#} =2 {exact:#} one {one:#} other {other:#}}';
    expect(formatMessage(exact, { count: 0 }, 'bn')).toBe('zero:০');
    expect(formatMessage(exact, { count: 2 }, 'bn')).toBe('exact:২');
    expect(formatMessage(exact, { count: 1 }, 'bn')).toBe('one:১');
  });

  it('replaces every # without localising literal crisis digits (#410)', () => {
    expect(
      formatMessage('{count, plural, other {# / #}}', { count: 12 }, 'bn'),
    ).toBe('১২ / ১২');
    expect(
      formatMessage(
        '{count, plural, other {Call 999 — # notes}}',
        { count: 2 },
        'bn',
      ),
    ).toBe('Call 999 — ২ notes');
  });

  it('handles select and nested select inside plural in both locales', () => {
    const enTpl =
      '{role, select, admin {Owner} moderator {Moderator} other {Member}}';
    const bnTpl =
      '{role, select, admin {মালিক} moderator {মডারেটর} other {সদস্য}}';

    expect(formatMessage(enTpl, { role: 'admin' }, 'en')).toBe('Owner');
    expect(formatMessage(enTpl, { role: 'moderator' }, 'en')).toBe('Moderator');
    expect(formatMessage(enTpl, { role: 'guest' }, 'en')).toBe('Member');

    expect(formatMessage(bnTpl, { role: 'admin' }, 'bn')).toBe('মালিক');
    expect(formatMessage(bnTpl, { role: 'other' }, 'bn')).toBe('সদস্য');

    const nestedEn =
      '{count, plural, =0 {No items} other {{kind, select, note {# notes} other {# entries}}}}';
    const nestedBn =
      '{count, plural, =0 {কোনো আইটেম নেই} other {{kind, select, note {#টি নোট} other {#টি এন্ট্রি}}}}';

    expect(formatMessage(nestedEn, { count: 0, kind: 'note' }, 'en')).toBe(
      'No items',
    );
    expect(formatMessage(nestedEn, { count: 3, kind: 'note' }, 'en')).toBe(
      '3 notes',
    );
    expect(formatMessage(nestedBn, { count: 3, kind: 'note' }, 'bn')).toBe(
      '৩টি নোট',
    );
    expect(formatMessage(nestedBn, { count: 4, kind: 'log' }, 'bn')).toBe(
      '৪টি এন্ট্রি',
    );
  });

  it('fails gracefully on malformed / unclosed braces', () => {
    expect(formatMessage('Broken {count, plural, one {a}', { count: 1 }, 'en')).toBe(
      'Broken {count, plural, one {a}',
    );
  });
});
