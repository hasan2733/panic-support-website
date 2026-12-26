/** Printable / copyable safety plan helpers (held PR #92). Pure + clipboard. */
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
    en: 'Remind myself: panic sensations peak and pass; I am physically safe',
    bn: 'নিজেকে মনে করাই: প্যানিকের অনুভূতি চূড়ায় উঠে কেটে যায়; শারীরিকভাবে আমি নিরাপদ',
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

/** English suggestions (unchanged) for callers that only need the text. */
export const SUGGESTED_COPING_STEPS: string[] =
  SUGGESTED_COPING_STEP_ITEMS.map((step) => step.en);

/** Parse free-text coping steps into clean individual step items. */
export function parsePlanSteps(stepsText: string): string[] {
  return stepsText
    .split(/\r?\n+/)
    .map((line) => line.replace(/^(?:\d+[.)]\s+|[-•*]\s+)/, '').trim())
    .filter(Boolean);
}

/** Serialize coping step items back to readable numbered safety-plan text. */
export function formatPlanSteps(items: string[]): string {
  const clean = items.map((s) => s.replace(/\s*\n+\s*/g, ' ').trim()).filter(Boolean);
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
  return items.map((item) => item.replace(/\s*\n+\s*/g, ' ').trim()).filter(Boolean).join('\n');
}

export type SafetyPlanLang = 'en' | 'bn';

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

export function buildSafetyPlanText(
  plan: SafetyPlanFields,
  lang: SafetyPlanLang = 'en',
): string {
  const bn = lang === 'bn';
  const body = SECTIONS.map((section) => {
    const label = sectionLabel(section, lang);
    return `${label}\n${'-'.repeat(label.length)}\n${plan[section.key].trim() || (bn ? '(নেই)' : '(none)')}`;
  }).join('\n\n');
  return `${bn ? 'আমার নিরাপত্তা পরিকল্পনা' : 'My safety plan'}\n\n${body}`;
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
body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
h1 { font-size: 1.7rem; margin: 0 0 .3rem; }
.date { color: #555; font-size: .85rem; margin: 0 0 2rem; }</style></head>
<body><h1>${title}</h1>
<p class="date">${bn ? 'ছাপা হয়েছে' : 'Printed on'} ${escapeHtml(dateStr)}${bn ? '।' : '.'}</p>
${SECTIONS.map((sec) => section(sectionLabel(sec, lang), plan[sec.key])).join('')}
</body></html>`;
}

/** Clipboard API with legacy fallback. True only if a copy actually happened;
 * the fallback textarea (holding the full plan) is always removed. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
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

/** Guest safety plan: device-local only, never uploaded. */
export const GUEST_SAFETY_PLAN_KEY = 'psw_guest_safety_plan';
export function loadGuestSafetyPlan(): SafetyPlanFields {
  try {
    const raw = localStorage.getItem(GUEST_SAFETY_PLAN_KEY);
    if (!raw) return { steps: '', contacts: '', emergency: '' };
    const p = JSON.parse(raw) as Partial<SafetyPlanFields>;
    return {
      steps: typeof p.steps === 'string' ? p.steps : '',
      contacts: typeof p.contacts === 'string' ? p.contacts : '',
      emergency: typeof p.emergency === 'string' ? p.emergency : '',
    };
  } catch { return { steps: '', contacts: '', emergency: '' }; }
}
export function saveGuestSafetyPlan(plan: SafetyPlanFields): void {
  try { localStorage.setItem(GUEST_SAFETY_PLAN_KEY, JSON.stringify(plan)); } catch { /* storage unavailable */ }
}
