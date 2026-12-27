/** Printable / copyable safety plan helpers (held PR #92). Pure + clipboard,
 *  plus the guest safety plan store (AES-GCM encrypted, device-local). */
import { createEncryptedObjectStore } from './encryptedObjectStore';
export interface SafetyPlanFields {
  steps: string;
  contacts: string;
  emergency: string;
}

export interface SuggestedCopingStep {
  en: string;
  bn: string;
}

export const SUGGESTED_COPING_STEP_ITEMS: SuggestedCopingStep[] = [
  {
    en: 'Slow breathing: inhale for 4 seconds, exhale softly for 6 seconds',
    bn: 'ধীরে শ্বাস: ৪ সেকেন্ড শ্বাস নিন, ৬ সেকেন্ড ধীরে ছাড়ুন',
  },
  {
    en: '5-4-3-2-1 grounding: name 5 things I see, 4 I feel, 3 I hear',
    bn: '5-4-3-2-1 গ্রাউন্ডিং: দেখতে পাওয়া ৫টি, অনুভব করা ৪টি, শুনতে পাওয়া ৩টি জিনিসের নাম বলুন',
  },
  {
    en: 'Sit down somewhere safe. Panic waves usually peak and ease; if I have worrying physical symptoms or feel unsafe, I will call 999 or seek urgent care',
    bn: 'নিরাপদ জায়গায় বসুন। প্যানিকের ঢেউ সাধারণত চূড়ায় উঠে কমে; উদ্বেগজনক শারীরিক লক্ষণ থাকলে বা অনিরাপদ বোধ করলে 999-এ কল করব বা জরুরি চিকিৎসা নেব',
  },
  {
    en: 'Sip cool water or splash cold water on my face',
    bn: 'ঠান্ডা পানি অল্প অল্প করে পান করুন বা মুখে ঠান্ডা পানি ছিটান',
  },
  {
    en: 'Step to fresh air or sit somewhere quiet and message a trusted person',
    bn: 'তাজা বাতাসে যান বা নিরিবিলি কোথাও বসে বিশ্বস্ত একজনকে মেসেজ করুন',
  },
];

/** Parse free-text coping steps into clean individual step items. */
export function parsePlanSteps(stepsText: string): string[] {
  return stepsText
    .split(/\r?\n+/)
    .map((line) => line.replace(/^(?:\d+[.)]\s+|[-•*]\s+)/, '').trim())
    .filter(Boolean);
}

/** Serialize coping step items back to readable numbered safety-plan text. */
export function formatPlanSteps(items: string[]): string {
  const clean = items
    .map((s) => s.replace(/\s*\n+\s*/g, ' ').trim())
    .filter(Boolean);
  return clean.map((item, idx) => `${idx + 1}. ${item}`).join('\n\n');
}

/** Parse emergency/backup lines into individual removable items. */
export function parsePlanLines(text: string): string[] {
  return text
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-•*]\s+/, '').trim())
    .filter(Boolean);
}

/** Format individual emergency note items back to newline-separated text. */
export function formatPlanLines(items: string[]): string {
  return items
    .map((item) => item.replace(/\s*\n+\s*/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export type SafetyPlanLang = 'en' | 'bn';

/**
 * Built-in crisis line prepended to every printed/copied safety plan,
 * so the numbers are there even if the user never typed them into
 * their own notes. 999 first; Kaan Pete Roi with its real hours.
 */
export const SAFETY_PLAN_CRISIS_LINE: Record<SafetyPlanLang, string> = {
  en: 'In immediate danger, call 999 first (free, 24/7). Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply).',
  bn: 'সরাসরি বিপদে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।',
};

/** Crisis lines as separate rows for share cards: 999 first, Kaan Pete
 * Roi with its real hours (not 24/7, not free). */
export function safetyPlanCrisisLines(lang: SafetyPlanLang): string[] {
  return lang === 'bn'
    ? [
        'জরুরি বিপদে আগে 999 নম্বরে কল করুন (দিনরাত খোলা, ফ্রি)।',
        'কথা বলার জন্য কান পেতে রই: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা; ২৪ ঘণ্টা নয়, সাধারণ কল খরচ হতে পারে)।',
      ]
    : [
        'In immediate danger, call 999 first (free, open day and night).',
        'To talk to someone, Kaan Pete Roi: 09612-119911 (daily 3pm–3am; not 24/7, a normal call charge may apply).',
      ];
}

const SECTIONS: {
  label: string;
  labelBn: string;
  key: keyof SafetyPlanFields;
}[] = [
  { label: 'My coping steps', labelBn: 'আমার সামলানোর ধাপ', key: 'steps' },
  {
    label: 'Trusted contacts notes',
    labelBn: 'বিশ্বস্ত যোগাযোগের নোট',
    key: 'contacts',
  },
  { label: 'Emergency notes', labelBn: 'জরুরি নোট', key: 'emergency' },
];

const sectionLabel = (
  section: (typeof SECTIONS)[number],
  lang: SafetyPlanLang,
) => (lang === 'bn' ? section.labelBn : section.label);

export function isSafetyPlanEmpty(plan: SafetyPlanFields): boolean {
  return SECTIONS.every(({ key }) => !plan[key].trim());
}

export interface SafetyPlanContact {
  name: string;
  relation?: string;
  phone?: string;
  email?: string;
}

export interface SafetyPlanExportOptions {
  /** Trusted people whose numbers belong on the offline plan. */
  contacts?: readonly SafetyPlanContact[];
  /** Explicit toggle; default on when contacts are supplied. */
  includeContacts?: boolean;
}

function contactLines(opts: SafetyPlanExportOptions | undefined): string[] {
  if (!opts?.contacts?.length || opts.includeContacts === false) return [];
  return opts.contacts
    .filter((c) => c.name.trim())
    .map((c) => {
      const bits = [
        c.name.trim(),
        c.relation?.trim() ? `(${c.relation.trim()})` : '',
        c.phone?.trim() ?? '',
        c.email?.trim() ?? '',
      ].filter(Boolean);
      return `- ${bits.join(' · ')}`;
    });
}

const contactsHeading = (lang: SafetyPlanLang) =>
  lang === 'bn'
    ? 'বিশ্বস্ত মানুষ (নাম ও নম্বর)'
    : 'Trusted people (names & numbers)';

export function buildSafetyPlanText(
  plan: SafetyPlanFields,
  lang: SafetyPlanLang = 'en',
  opts?: SafetyPlanExportOptions,
): string {
  const bn = lang === 'bn';
  const body = SECTIONS.map((section) => {
    const label = sectionLabel(section, lang);
    return `${label}\n${'-'.repeat(label.length)}\n${plan[section.key].trim() || (bn ? '(নেই)' : '(none)')}`;
  }).join('\n\n');
  const people = contactLines(opts);
  const peopleBlock = people.length
    ? `\n\n${contactsHeading(lang)}\n${'-'.repeat(contactsHeading(lang).length)}\n${people.join('\n')}`
    : '';
  return `${bn ? 'আমার নিরাপত্তা পরিকল্পনা' : 'My safety plan'}\n\n${SAFETY_PLAN_CRISIS_LINE[lang]}${peopleBlock}\n\n${body}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildSafetyPlanPrintHtml(
  plan: SafetyPlanFields,
  dateStr: string,
  lang: SafetyPlanLang = 'en',
  opts?: SafetyPlanExportOptions,
): string {
  const bn = lang === 'bn';
  const title = bn ? 'আমার নিরাপত্তা পরিকল্পনা' : 'My safety plan';
  const section = (label: string, value: string) => `
        <section style="margin:0 0 1.5rem 0;">
          <h2 style="margin:0 0 .4rem;font-size:.95rem;letter-spacing:.08em;text-transform:uppercase;color:#555;">${escapeHtml(label)}</h2>
          <div style="white-space:pre-wrap;font-size:1.05rem;line-height:1.65;color:#111;">${escapeHtml(value.trim() || (bn ? '(নেই)' : '(none)'))}</div>
        </section>`;
  return `<!doctype html>
<html lang="${bn ? 'bn' : 'en'}"><head><meta charset="utf-8">
<title>${title}</title>
<style>@page { margin: 2cm; } html { font-size: 15px; }
body { font-family: Georgia, 'Noto Serif Bengali', 'Noto Sans Bengali', 'Times New Roman', serif; color: #111; margin: 0; }
h1 { font-size: 1.7rem; margin: 0 0 .3rem; }
.date { color: #555; font-size: .85rem; margin: 0 0 2rem; }</style></head>
<body><h1>${title}</h1>
<p class="date">${bn ? 'ছাপা হয়েছে' : 'Printed on'} ${escapeHtml(dateStr)}${bn ? '।' : '.'}</p>
<p style="margin:0 0 1.5rem;padding:.8rem 1rem;border:2px solid #111;font-size:1.05rem;line-height:1.6;">${escapeHtml(SAFETY_PLAN_CRISIS_LINE[lang])}</p>
${contactLines(opts).length ? section(contactsHeading(lang), contactLines(opts).join('\n')) : ''}${SECTIONS.map((sec) => section(sectionLabel(sec, lang), plan[sec.key])).join('')}
</body></html>`;
}

/** Clipboard API with legacy fallback. True only if a copy actually happened;
 * the fallback textarea (holding the full plan) is always removed. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText)
      throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.readOnly = true;
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    try {
      textarea.focus({ preventScroll: true });
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
      previouslyFocused?.focus?.({ preventScroll: true });
    }
  }
}

/**
 * Guest safety plan: device-local only, never uploaded. AES-GCM
 * encrypted at rest (same pattern as emergency contacts) and
 * registered in dataStores under the guest scope, so guest
 * export/delete-all cover it. Pre-encryption plain-JSON plans are
 * read once and re-saved encrypted in place.
 */
export const GUEST_SAFETY_PLAN_KEY = 'psw_guest_safety_plan';

const emptySafetyPlan = (): SafetyPlanFields => ({
  steps: '',
  contacts: '',
  emergency: '',
});

export function parseSafetyPlanFields(value: unknown): SafetyPlanFields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return emptySafetyPlan();
  }
  const p = value as Partial<SafetyPlanFields>;
  return {
    steps: typeof p.steps === 'string' ? p.steps : '',
    contacts: typeof p.contacts === 'string' ? p.contacts : '',
    emergency: typeof p.emergency === 'string' ? p.emergency : '',
  };
}

const guestSafetyPlanStore = createEncryptedObjectStore<SafetyPlanFields>({
  keyId: 'guest-safety-plan-aes-gcm',
  storageKey: () => GUEST_SAFETY_PLAN_KEY,
  storageKeyPrefix: GUEST_SAFETY_PLAN_KEY,
  parse: parseSafetyPlanFields,
  empty: emptySafetyPlan,
  changedEvent: 'psw-guest-safety-plan-changed',
});

/** Sync read; empty while an encrypted plan is still decrypting
 *  (see guestSafetyPlanPending + subscribeGuestSafetyPlan). */
export function loadGuestSafetyPlan(): SafetyPlanFields {
  return guestSafetyPlanStore.read(null).value;
}

export function guestSafetyPlanPending(): boolean {
  return guestSafetyPlanStore.read(null).pending;
}

/** Async read that waits for decryption/migration (export/import). */
export function loadGuestSafetyPlanAsync(): Promise<SafetyPlanFields> {
  return guestSafetyPlanStore.readAsync(null);
}

export function saveGuestSafetyPlan(plan: SafetyPlanFields): void {
  guestSafetyPlanStore.write(plan, null);
}

export function flushGuestSafetyPlanWrites(): Promise<void> {
  return guestSafetyPlanStore.flush(null);
}

export function decryptGuestSafetyPlan(raw: string): Promise<SafetyPlanFields> {
  return guestSafetyPlanStore.decryptRaw(raw);
}

export function clearGuestSafetyPlanCache(): void {
  guestSafetyPlanStore.clearCache(null);
}

export function subscribeGuestSafetyPlan(onChange: () => void): () => void {
  return guestSafetyPlanStore.subscribe(onChange);
}
