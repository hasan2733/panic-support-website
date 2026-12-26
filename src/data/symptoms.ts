/**
 * The panic symptoms shared by the episode tracker and the emergency notification.
 * One list, one set of wordings, so both screens describe the same symptoms the same way.
 * Screens that track extra symptoms keep those as a small per-screen addition.
 *
 * `en` is the stored value and never changes; `bn` is display-only.
 */

export interface PanicSymptom {
  en: string;
  bn: string;
}

export const PANIC_SYMPTOM_ITEMS: PanicSymptom[] = [
  { en: 'Racing or pounding heart', bn: 'বুক ধড়ফড় করা' },
  { en: 'Shortness of breath', bn: 'শ্বাসকষ্ট' },
  { en: 'Dizziness or lightheadedness', bn: 'মাথা ঘোরা' },
  { en: 'Chest tightness or pain', bn: 'বুকে চাপ বা ব্যথা' },
  { en: 'Sweating or chills', bn: 'ঘাম বা শীত লাগা' },
  { en: 'Trembling or shaking', bn: 'কাঁপুনি' },
  { en: 'Nausea or stomach upset', bn: 'বমি বমি ভাব' },
];

/** Stored English wordings (unchanged). */
export const PANIC_SYMPTOMS: string[] = PANIC_SYMPTOM_ITEMS.map((s) => s.en);

/** Bangla display wording for a stored symptom; unknown values pass through. */
export function symptomBn(en: string): string {
  return PANIC_SYMPTOM_ITEMS.find((s) => s.en === en)?.bn ?? en;
}
