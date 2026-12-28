import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SUMMARY_SECTIONS,
  buildCarePartnerPrintHtml,
  buildCarePartnerText,
  buildSummaryCardPrintHtml,
  buildSummaryCardText,
  carePartnerStorageKey,
  isCarePartnerEmpty,
  isSummaryCardEmpty,
  loadCarePartner,
  sanitizeCarePartner,
  saveCarePartner,
  type SummaryCardInput,
} from './shareCard';
import { buildSafetyPlanPrintHtml, buildSafetyPlanText } from './safetyPlan';

const input = (over: Partial<SummaryCardInput> = {}): SummaryCardInput => ({
  plan: { steps: 'Breathe slowly', contacts: 'secret note', emergency: 'Hospital X' },
  copingToolNames: ['Practice studio'],
  trustedContact: { name: 'Rahim', phone: '01700000000' },
  sections: { ...DEFAULT_SUMMARY_SECTIONS },
  ...over,
});

describe('summary card (F31 free alternative)', () => {
  it('defaults to helplines only — sensitive sections excluded', () => {
    const text = buildSummaryCardText(input());
    expect(text).toContain('999');
    expect(text).toContain('09612-119911');
    expect(text).toContain('3pm–3am');
    expect(text).not.toContain('Breathe slowly');
    expect(text).not.toContain('secret note');
    expect(text).not.toContain('Rahim');
    expect(text).not.toContain('Practice studio');
    expect(text).toContain('cannot be taken back');
  });

  it('includes only the sections the user opts into', () => {
    const text = buildSummaryCardText(
      input({
        sections: {
          helplines: false,
          safetyPlan: true,
          copingTools: true,
          trustedContact: true,
        },
      }),
    );
    expect(text).toContain('Breathe slowly');
    expect(text).toContain('Hospital X');
    expect(text).toContain('Practice studio');
    expect(text).toContain('Rahim — 01700000000');
    // Backup contact notes are never part of the card.
    expect(text).not.toContain('secret note');
    expect(text).not.toContain('09612-119911');
  });

  it('empty when nothing chosen has content', () => {
    const none = input({
      sections: {
        helplines: false,
        safetyPlan: false,
        copingTools: false,
        trustedContact: false,
      },
    });
    expect(isSummaryCardEmpty(none)).toBe(true);
    expect(isSummaryCardEmpty(input())).toBe(false);
  });

  it('Bangla card with Bangla crisis hours', () => {
    const text = buildSummaryCardText(input(), 'bn');
    expect(text).toContain('আমার সারসংক্ষেপ কার্ড');
    expect(text).toContain('কান পেতে রই: 09612-119911');
    expect(text).toContain('বিকেল ৩টা–রাত ৩টা');
    expect(text).toContain('ফেরত নেওয়া');
  });

  it('print HTML escapes user text', () => {
    const html = buildSummaryCardPrintHtml(
      input({
        plan: { steps: '<script>alert(1)</script>', contacts: '', emergency: '' },
        sections: { ...DEFAULT_SUMMARY_SECTIONS, safetyPlan: true },
      }),
      '27 Dec',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('999');
  });
});

describe('care-partner one-pager (F39 free alternative)', () => {
  const fields = {
    helps: 'Sit near me',
    doesntHelp: 'Do not crowd me',
    whoToCall: 'Rahim 01700000000',
  };

  it('leads with 999/Kaan, then the filled sections, with honesty copy', () => {
    const text = buildCarePartnerText(fields);
    expect(text.indexOf('999')).toBeLessThan(text.indexOf('Sit near me'));
    expect(text).toContain('09612-119911');
    expect(text).toContain('Do not crowd me');
    expect(text).toContain('Rahim 01700000000');
    expect(text).toContain('nobody was given access');
    expect(isCarePartnerEmpty(fields)).toBe(false);
    expect(isCarePartnerEmpty({ helps: ' ', doesntHelp: '', whoToCall: '' })).toBe(true);
  });

  it('Bangla one-pager and print HTML', () => {
    const text = buildCarePartnerText(fields, 'bn');
    expect(text).toContain('প্যানিক হলে আমাকে যেভাবে সাহায্য করবেন');
    expect(text).toContain('যা আমাকে সাহায্য করে');
    const html = buildCarePartnerPrintHtml(fields, '২৭ ডিসেম্বর', 'bn');
    expect(html).toContain('<html lang="bn">');
    expect(html).toContain('999');
  });

  describe('device-local draft storage', () => {
    beforeEach(() => localStorage.clear());

    it('scopes guest and accounts apart', () => {
      saveCarePartner(null, fields);
      expect(loadCarePartner(null)).toEqual(fields);
      expect(loadCarePartner('uid-1')).toEqual({
        helps: '',
        doesntHelp: '',
        whoToCall: '',
      });
      expect(carePartnerStorageKey(null)).toBe('psw_care_partner_card');
      expect(carePartnerStorageKey('uid-1')).toBe('psw_care_partner_card_uid-1');
    });

    it('sanitizes corrupt values', () => {
      expect(sanitizeCarePartner(null).helps).toBe('');
      expect(sanitizeCarePartner({ helps: 42, whoToCall: 'x' })).toEqual({
        helps: '',
        doesntHelp: '',
        whoToCall: 'x',
      });
      localStorage.setItem('psw_care_partner_card', '{broken');
      expect(loadCarePartner(null).helps).toBe('');
    });
  });
});

describe('safety plan print/copy crisis prepend', () => {
  const plan = { steps: 'Breathe', contacts: '', emergency: '' };
  it('999/Kaan lead the copied and printed plan, EN and BN', () => {
    const text = buildSafetyPlanText(plan);
    expect(text.indexOf('999')).toBeLessThan(text.indexOf('Breathe'));
    expect(text).toContain('09612-119911, daily 3pm–3am');
    const bn = buildSafetyPlanText(plan, 'bn');
    expect(bn).toContain('কান পেতে রই: 09612-119911');
    const html = buildSafetyPlanPrintHtml(plan, '27 Dec');
    expect(html).toContain('In immediate danger, call 999 first');
    expect(html.indexOf('999')).toBeLessThan(html.indexOf('Breathe'));
  });
});
