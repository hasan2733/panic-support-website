/** Printable / copyable safety plan helpers (held PR #92). Pure + clipboard. */
export interface SafetyPlanFields {
  steps: string;
  contacts: string;
  emergency: string;
}

export const SUGGESTED_COPING_STEPS: string[] = [
  'Slow breathing: inhale for 4 seconds, exhale softly for 6 seconds',
  '5-4-3-2-1 grounding: name 5 things I see, 4 I feel, 3 I hear',
  'Remind myself: panic sensations peak and pass; I am physically safe',
  'Sip cool water or splash cold water on my face',
  'Step to fresh air or sit somewhere quiet and message a trusted person',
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

const SECTIONS: { label: string; key: keyof SafetyPlanFields }[] = [
  { label: 'My coping steps', key: 'steps' },
  { label: 'Trusted contacts notes', key: 'contacts' },
  { label: 'Emergency notes', key: 'emergency' },
];

export function isSafetyPlanEmpty(plan: SafetyPlanFields): boolean {
  return SECTIONS.every(({ key }) => !plan[key].trim());
}

export function buildSafetyPlanText(plan: SafetyPlanFields): string {
  const body = SECTIONS.map(
    ({ label, key }) =>
      `${label}\n${'-'.repeat(label.length)}\n${plan[key].trim() || '(none)'}`,
  ).join('\n\n');
  return `My safety plan\n\n${body}`;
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
): string {
  const section = (label: string, value: string) => `
        <section style="margin:0 0 1.5rem 0;">
          <h2 style="margin:0 0 .4rem;font-size:.95rem;letter-spacing:.08em;text-transform:uppercase;color:#555;">${escapeHtml(label)}</h2>
          <div style="white-space:pre-wrap;font-size:1.05rem;line-height:1.65;color:#111;">${escapeHtml(value.trim() || '(none)')}</div>
        </section>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>My safety plan</title>
<style>@page { margin: 2cm; } html { font-size: 15px; }
body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
h1 { font-size: 1.7rem; margin: 0 0 .3rem; }
.date { color: #555; font-size: .85rem; margin: 0 0 2rem; }</style></head>
<body><h1>My safety plan</h1>
<p class="date">Printed on ${escapeHtml(dateStr)}.</p>
${SECTIONS.map(({ label, key }) => section(label, plan[key])).join('')}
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
