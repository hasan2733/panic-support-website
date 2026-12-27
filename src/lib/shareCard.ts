/**
 * F31/F39 free alternatives to server share links / care-partner grants.
 *
 * A scoped, expiring share link and a live care-partner account grant
 * both need a backend (Cloud Functions / Blaze), which this project
 * does not use. Instead the user builds a card on their own device,
 * previews exactly what is in it, and prints / copies / downloads it
 * locally. Nothing is uploaded, nobody gets account access, and the
 * copy says plainly that a file or printed page cannot be taken back
 * once it has been sent.
 */
import {
  escapeHtml,
  safetyPlanCrisisLines,
  type SafetyPlanFields,
} from './safetyPlan';
import { scopedKey, type DataScope } from './dataStores';

export type ShareCardLang = 'en' | 'bn';

/** Crisis lines always lead every card: 999 first, Kaan with hours. */
export const crisisLines = safetyPlanCrisisLines;

export const SHARE_HONESTY = {
  en: 'Made on your device — nothing was uploaded and nobody was given access to your account. Once you send or hand over this card it cannot be taken back or switched off, so share only what you are comfortable sharing.',
  bn: 'আপনার ডিভাইসেই তৈরি — কিছুই আপলোড হয়নি, কাউকে আপনার অ্যাকাউন্টের অনুমতি দেওয়া হয়নি। একবার পাঠিয়ে বা হাতে দিলে এই কার্ড ফেরত নেওয়া বা বন্ধ করা যায় না, তাই যতটুকু শেয়ার করতে স্বস্তি বোধ করেন শুধু ততটুকুই শেয়ার করুন।',
} as const;

/* ------------------------------------------------------------------ */
/* F31 alternative: user-controlled summary card                       */
/* ------------------------------------------------------------------ */

export interface SummaryCardSections {
  /** Safety-plan coping steps + emergency notes. */
  safetyPlan: boolean;
  /** Pinned coping tools (names only). */
  copingTools: boolean;
  /** One trusted contact the user picks (name + phone). */
  trustedContact: boolean;
  /** 999 / Kaan Pete Roi lines. On by default; user may turn off. */
  helplines: boolean;
}

/** Sensitive sections start OFF; only the public helplines start on. */
export const DEFAULT_SUMMARY_SECTIONS: SummaryCardSections = {
  safetyPlan: false,
  copingTools: false,
  trustedContact: false,
  helplines: true,
};

export interface SummaryCardInput {
  plan: SafetyPlanFields;
  copingToolNames: string[];
  trustedContact: { name: string; phone?: string } | null;
  sections: SummaryCardSections;
}

interface CardSection {
  label: string;
  body: string;
}

function summarySections(
  input: SummaryCardInput,
  lang: ShareCardLang,
): CardSection[] {
  const bn = lang === 'bn';
  const out: CardSection[] = [];
  if (input.sections.helplines) {
    out.push({
      label: bn ? 'জরুরি নম্বর' : 'Emergency numbers',
      body: crisisLines(lang).join('\n'),
    });
  }
  if (input.sections.safetyPlan) {
    const parts = [
      input.plan.steps.trim() &&
        `${bn ? 'আমার সামলানোর ধাপ' : 'My coping steps'}\n${input.plan.steps.trim()}`,
      input.plan.emergency.trim() &&
        `${bn ? 'জরুরি নোট' : 'Emergency notes'}\n${input.plan.emergency.trim()}`,
    ].filter(Boolean) as string[];
    if (parts.length) {
      out.push({
        label: bn ? 'আমার নিরাপত্তা পরিকল্পনা' : 'My safety plan',
        body: parts.join('\n\n'),
      });
    }
  }
  if (input.sections.copingTools && input.copingToolNames.length) {
    out.push({
      label: bn ? 'যে টুলগুলো আমাকে সাহায্য করে' : 'Tools that help me',
      body: input.copingToolNames.map((n) => `• ${n}`).join('\n'),
    });
  }
  if (input.sections.trustedContact && input.trustedContact?.name.trim()) {
    const c = input.trustedContact;
    out.push({
      label: bn ? 'আমার বিশ্বস্ত যোগাযোগ' : 'My trusted contact',
      body: c.phone?.trim() ? `${c.name.trim()} — ${c.phone.trim()}` : c.name.trim(),
    });
  }
  return out;
}

/** True when the chosen sections would produce an empty card. */
export function isSummaryCardEmpty(
  input: SummaryCardInput,
  lang: ShareCardLang = 'en',
): boolean {
  return summarySections(input, lang).length === 0;
}

export function buildSummaryCardText(
  input: SummaryCardInput,
  lang: ShareCardLang = 'en',
): string {
  const bn = lang === 'bn';
  const title = bn ? 'আমার সারসংক্ষেপ কার্ড' : 'My summary card';
  const body = summarySections(input, lang)
    .map((s) => `${s.label}\n${'-'.repeat(s.label.length)}\n${s.body}`)
    .join('\n\n');
  return `${title}\n\n${body}\n\n${SHARE_HONESTY[lang]}`;
}

/* ------------------------------------------------------------------ */
/* F39 alternative: care-partner "how to help me" one-pager            */
/* ------------------------------------------------------------------ */

export interface CarePartnerFields {
  /** What helps me during a panic attack. */
  helps: string;
  /** What does not help / please don't. */
  doesntHelp: string;
  /** Who to call (name + number, free text). */
  whoToCall: string;
}

export const EMPTY_CARE_PARTNER: CarePartnerFields = {
  helps: '',
  doesntHelp: '',
  whoToCall: '',
};

export function isCarePartnerEmpty(fields: CarePartnerFields): boolean {
  return !fields.helps.trim() && !fields.doesntHelp.trim() && !fields.whoToCall.trim();
}

function carePartnerSections(
  fields: CarePartnerFields,
  lang: ShareCardLang,
): CardSection[] {
  const bn = lang === 'bn';
  // 999/Kaan always lead the one-pager, before anything personal.
  const out: CardSection[] = [
    {
      label: bn ? 'জরুরি নম্বর' : 'Emergency numbers',
      body: crisisLines(lang).join('\n'),
    },
  ];
  if (fields.helps.trim()) {
    out.push({
      label: bn ? 'যা আমাকে সাহায্য করে' : 'What helps me',
      body: fields.helps.trim(),
    });
  }
  if (fields.doesntHelp.trim()) {
    out.push({
      label: bn ? 'যা সাহায্য করে না' : 'What does not help',
      body: fields.doesntHelp.trim(),
    });
  }
  if (fields.whoToCall.trim()) {
    out.push({
      label: bn ? 'কাকে কল করবেন' : 'Who to call',
      body: fields.whoToCall.trim(),
    });
  }
  return out;
}

export function buildCarePartnerText(
  fields: CarePartnerFields,
  lang: ShareCardLang = 'en',
): string {
  const bn = lang === 'bn';
  const title = bn
    ? 'প্যানিক হলে আমাকে যেভাবে সাহায্য করবেন'
    : 'How to help me during a panic attack';
  const body = carePartnerSections(fields, lang)
    .map((s) => `${s.label}\n${'-'.repeat(s.label.length)}\n${s.body}`)
    .join('\n\n');
  return `${title}\n\n${body}\n\n${SHARE_HONESTY[lang]}`;
}

/** Device-local draft of the one-pager, scoped per guest/account so it
 * never leaks between accounts on a shared device. Registered in
 * dataStores (export / delete-all / logout cover it). Never uploaded. */
export const CARE_PARTNER_STORAGE_KEY = 'psw_care_partner_card';
export const carePartnerStorageKey = (scope: DataScope) =>
  scopedKey(CARE_PARTNER_STORAGE_KEY, scope);

export function sanitizeCarePartner(value: unknown): CarePartnerFields {
  if (!value || typeof value !== 'object') return { ...EMPTY_CARE_PARTNER };
  const v = value as Partial<Record<keyof CarePartnerFields, unknown>>;
  const str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 4000) : '');
  return {
    helps: str(v.helps),
    doesntHelp: str(v.doesntHelp),
    whoToCall: str(v.whoToCall),
  };
}

export function loadCarePartner(scope: DataScope): CarePartnerFields {
  try {
    const raw = localStorage.getItem(carePartnerStorageKey(scope));
    return raw ? sanitizeCarePartner(JSON.parse(raw)) : { ...EMPTY_CARE_PARTNER };
  } catch {
    return { ...EMPTY_CARE_PARTNER };
  }
}

export function saveCarePartner(scope: DataScope, fields: CarePartnerFields): void {
  try {
    localStorage.setItem(
      carePartnerStorageKey(scope),
      JSON.stringify(sanitizeCarePartner(fields)),
    );
  } catch {
    /* storage unavailable — the card still prints/copies from state */
  }
}

/* ------------------------------------------------------------------ */
/* Printable page (shared)                                             */
/* ------------------------------------------------------------------ */

function buildCardPrintHtml(
  title: string,
  sections: CardSection[],
  dateStr: string,
  lang: ShareCardLang,
): string {
  const bn = lang === 'bn';
  const section = (s: CardSection) => `
        <section style="margin:0 0 1.5rem 0;">
          <h2 style="margin:0 0 .4rem;font-size:.95rem;letter-spacing:.08em;text-transform:uppercase;color:#555;">${escapeHtml(s.label)}</h2>
          <div style="white-space:pre-wrap;font-size:1.05rem;line-height:1.65;color:#111;">${escapeHtml(s.body)}</div>
        </section>`;
  return `<!doctype html>
<html lang="${bn ? 'bn' : 'en'}"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>@page { margin: 2cm; } html { font-size: 15px; }
body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
h1 { font-size: 1.7rem; margin: 0 0 .3rem; }
.date { color: #555; font-size: .85rem; margin: 0 0 2rem; }
.note { color: #555; font-size: .85rem; line-height: 1.6; border-top: 1px solid #ccc; padding-top: .8rem; }</style></head>
<body><h1>${escapeHtml(title)}</h1>
<p class="date">${bn ? 'ছাপা হয়েছে' : 'Printed on'} ${escapeHtml(dateStr)}${bn ? '।' : '.'}</p>
${sections.map(section).join('')}
<p class="note">${escapeHtml(SHARE_HONESTY[lang])}</p>
</body></html>`;
}

export function buildSummaryCardPrintHtml(
  input: SummaryCardInput,
  dateStr: string,
  lang: ShareCardLang = 'en',
): string {
  return buildCardPrintHtml(
    lang === 'bn' ? 'আমার সারসংক্ষেপ কার্ড' : 'My summary card',
    summarySections(input, lang),
    dateStr,
    lang,
  );
}

export function buildCarePartnerPrintHtml(
  fields: CarePartnerFields,
  dateStr: string,
  lang: ShareCardLang = 'en',
): string {
  return buildCardPrintHtml(
    lang === 'bn'
      ? 'প্যানিক হলে আমাকে যেভাবে সাহায্য করবেন'
      : 'How to help me during a panic attack',
    carePartnerSections(fields, lang),
    dateStr,
    lang,
  );
}

/** Download card text as a local .txt file. No upload anywhere. */
export function downloadCardText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
