/**
 * Display labels for raw stored enums in the report. Stored values are
 * never changed — these maps only translate at display time, and any
 * unknown value passes through unchanged. English output is unchanged
 * (except technique ids, which now show their display name).
 */
import type { Lang } from './types';

/**
 * Format a stored ISO date key (YYYY-MM-DD) for display in the
 * selected locale (#291): en-GB for English, bn-BD for Bangla.
 * Parsed as UTC and formatted in UTC so the calendar day never
 * shifts with the viewer's timezone. Anything that is not a valid
 * ISO date key passes through unchanged. Stored values, CSV and
 * filenames keep the ISO key — this is display only.
 */
export function formatReportDate(iso: string, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (
    date.getUTCFullYear() !== Number(m[1]) ||
    date.getUTCMonth() !== Number(m[2]) - 1 ||
    date.getUTCDate() !== Number(m[3])
  ) {
    return iso;
  }
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

const CLASSIFICATION_BN: Record<string, string> = {
  yes: 'হ্যাঁ (প্যানিক)',
  no: 'না',
  unsure: 'নিশ্চিত নই',
};

const DRAMA_ROLE_BN: Record<string, string> = {
  victim: 'ভিকটিম',
  persecutor: 'পারসিকিউটর',
  rescuer: 'রেসকিউয়ার',
  adult: 'প্রাপ্তবয়স্ক',
};

const PRACTICE_KIND_BN: Record<string, string> = {
  technique: 'কৌশল',
  meditation: 'ধ্যান',
  'small-step': 'ছোট পদক্ষেপ',
  game: 'শান্ত করার খেলা',
};

const MOOD_BN: Record<string, string> = {
  calm: 'শান্ত',
  okay: 'ঠিক আছে',
  anxious: 'উদ্বিগ্ন',
  tense: 'টেনশনে',
  low: 'মন ভালো নেই',
};

const SLEEP_QUALITY_BN: Record<string, string> = {
  poor: 'খারাপ',
  okay: 'মোটামুটি',
  good: 'ভালো',
  great: 'খুব ভালো',
};

const SUBKIND_BN: Record<string, string> = {
  gratitude: 'কৃতজ্ঞতা',
  weekly: 'সাপ্তাহিক',
  general: 'সাধারণ',
  note: 'নোট',
};

/** Technique/meditation display names keyed by stored techniqueId. */
const TECHNIQUE_NAMES: Record<string, { en: string; bn: string }> = {
  'calm-breath-46': { en: 'Calm 4–6 breathing', bn: 'শান্ত 4–6 শ্বাস' },
  'box-breathing': { en: 'Box breathing', bn: 'বক্স শ্বাস' },
  'five-senses': { en: '5-4-3-2-1 grounding', bn: '5-4-3-2-1 গ্রাউন্ডিং' },
  'cold-water': { en: 'Cold water reset', bn: 'ঠান্ডা পানির রিসেট' },
  pmr: { en: 'Progressive muscle relaxation', bn: 'ধাপে ধাপে পেশি শিথিল করা' },
  'shoulder-drop': {
    en: 'Shoulder drop & jaw release',
    bn: 'কাঁধ নামানো ও চোয়াল ছাড়া',
  },
  'body-scan': { en: 'Gentle body scan', bn: 'হালকা বডি স্ক্যান' },
  'thought-labeling': { en: 'Thought labeling', bn: 'ভাবনার নাম দেওয়া' },
  'self-compassion': {
    en: 'Self-compassion pause',
    bn: 'নিজের প্রতি মমতার বিরতি',
  },
  'worry-time': { en: 'Scheduled worry time', bn: 'নির্ধারিত দুশ্চিন্তার সময়' },
  'calm-breathing': { en: 'Calm Breathing', bn: 'শান্ত শ্বাসের ধ্যান' },
  'muscle-relaxation': {
    en: 'Progressive Muscle Relaxation',
    bn: 'ধাপে ধাপে পেশি শিথিল করার ধ্যান',
  },
  'grounding-meditation': {
    en: 'Five Senses Grounding',
    bn: 'পাঁচ ইন্দ্রিয়ের গ্রাউন্ডিং',
  },
  'small-step': { en: 'Small step', bn: 'ছোট পদক্ষেপ' },
  'game-reset': { en: 'One-minute reset', bn: 'এক মিনিটের রিসেট' },
  'game-ripples': { en: 'Calm ripples', bn: 'শান্ত ঢেউ' },
  'game-breath': { en: 'Breath orb', bn: 'শ্বাসের গোলক' },
  'game-match': { en: 'Memory match', bn: 'স্মৃতি মেলানো' },
  'game-grid': { en: 'Zen grid', bn: 'জেন গ্রিড' },
  'game-garden': { en: 'Sound garden', bn: 'শব্দের বাগান' },
  'game-worry': { en: 'Worry balloon', bn: 'দুশ্চিন্তার বেলুন' },
  'game-dot': { en: 'Calm dot', bn: 'শান্ত বিন্দু' },
  'game-colour': { en: 'Color match', bn: 'রঙ মেলানো' },
  'game-countback': { en: 'Count back', bn: 'উল্টো গোনা' },
  'game-drama': { en: 'Drama Triangle', bn: 'ড্রামা ট্রায়াঙ্গল' },
};

const pick = (
  map: Record<string, string>,
  value: string,
  lang: Lang,
): string => (lang === 'bn' ? (map[value] ?? value) : value);

export const classificationLabel = (v: string, lang: Lang) =>
  pick(CLASSIFICATION_BN, v, lang);
export const dramaRoleLabel = (v: string, lang: Lang) =>
  pick(DRAMA_ROLE_BN, v, lang);
export const practiceKindLabel = (v: string, lang: Lang) =>
  pick(PRACTICE_KIND_BN, v, lang);
export const moodLabel = (v: string, lang: Lang) => pick(MOOD_BN, v, lang);
export const sleepQualityLabel = (v: string, lang: Lang) =>
  pick(SLEEP_QUALITY_BN, v, lang);
export const subkindLabel = (v: string, lang: Lang) =>
  pick(SUBKIND_BN, v, lang);

export function techniqueLabel(id: string, lang: Lang): string {
  const name = TECHNIQUE_NAMES[id] ?? TECHNIQUE_NAMES[`game-${id}`];
  return name ? name[lang] : id;
}

/** Map the keys of [value, count] pairs through a label function. */
export const labelCounts = (
  counts: [string, number][],
  label: (value: string) => string,
): [string, number][] => counts.map(([k, v]) => [label(k), v]);
