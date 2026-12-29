/**
 * "Was it panic?" reflective check — logic only, no UI.
 *
 * Many people log an episode unsure whether it was panic. This turns
 * a few taps (how it started, what they felt, what they were
 * thinking, what actually happened) into a calm qualitative summary:
 * panic-like / unclear / medical-check-first, with the reasons drawn
 * from their own answers.
 *
 * Safety boundaries, by design:
 * - Never a diagnosis, never "it was / was not panic", never a
 *   probability or score shown to the person.
 * - Any reported red flag overrides everything: medical-first.
 * - "Not sure" answers add no weight either way; too little signal
 *   stays honestly "unclear".
 * - The result never changes panic counting — the person's own
 *   classification (yes/no/unsure) remains the only label that counts.
 */
import type { EpisodeReflection, ReflectionResult } from '../types';

export interface ReflectionOption {
  id: string;
  en: string;
  bn: string;
}

export const THOUGHT_OPTIONS: ReflectionOption[] = [
  {
    id: 'dying',
    en: 'I thought I might die',
    bn: 'মনে হচ্ছিল আমি মরে যেতে পারি',
  },
  {
    id: 'heart',
    en: 'I feared a heart problem',
    bn: 'হৃদ্‌যন্ত্রের সমস্যার ভয় হচ্ছিল',
  },
  {
    id: 'control',
    en: 'I feared losing control',
    bn: 'নিয়ন্ত্রণ হারানোর ভয় হচ্ছিল',
  },
  { id: 'faint', en: 'I thought I would faint', bn: 'মনে হচ্ছিল অজ্ঞান হয়ে যাব' },
  {
    id: 'embarrassment',
    en: 'I feared embarrassment',
    bn: 'লজ্জায় পড়ার ভয় হচ্ছিল',
  },
  {
    id: 'trapped',
    en: 'I felt trapped / had to escape',
    bn: 'আটকে গেছি মনে হচ্ছিল / পালাতে ইচ্ছে হচ্ছিল',
  },
  {
    id: 'none',
    en: 'No clear fearful thought',
    bn: 'স্পষ্ট কোনো ভয়ের চিন্তা ছিল না',
  },
  { id: 'unsure', en: 'Not sure', bn: 'নিশ্চিত নই' },
];

export const TRIGGER_OPTIONS: ReflectionOption[] = [
  { id: 'crowd', en: 'Crowd / transport', bn: 'ভিড় / যানবাহন' },
  { id: 'work-study', en: 'Work / study pressure', bn: 'কাজ / পড়াশোনার চাপ' },
  { id: 'conflict', en: 'Argument / bad news', bn: 'ঝগড়া / খারাপ খবর' },
  {
    id: 'body-sensation',
    en: 'A body sensation scared me',
    bn: 'শরীরের কোনো অনুভূতি ভয় পাইয়ে দিয়েছিল',
  },
  {
    id: 'caffeine',
    en: 'Tea / coffee / energy drink',
    bn: 'চা / কফি / এনার্জি ড্রিংক',
  },
  { id: 'poor-sleep', en: 'Poor sleep / tired', bn: 'ঘুম কম / ক্লান্ত' },
  {
    id: 'out-of-nowhere',
    en: 'Out of nowhere',
    bn: 'হঠাৎ কোথা থেকে এলো বুঝিনি',
  },
  { id: 'unsure', en: 'Not sure', bn: 'নিশ্চিত নই' },
];

export const ACTION_OPTIONS: ReflectionOption[] = [
  { id: 'sat-down', en: 'Sat / lay down', bn: 'বসে / শুয়ে পড়েছিলাম' },
  { id: 'breathing', en: 'Slow breathing', bn: 'ধীরে শ্বাস নিয়েছিলাম' },
  { id: 'left-place', en: 'Left the place', bn: 'জায়গাটি ছেড়ে গিয়েছিলাম' },
  {
    id: 'called-someone',
    en: 'Called / told someone',
    bn: 'কাউকে কল করেছিলাম / জানিয়েছিলাম',
  },
  { id: 'water', en: 'Drank water', bn: 'পানি খেয়েছিলাম' },
  { id: 'waited', en: 'Just waited', bn: 'শুধু অপেক্ষা করেছিলাম' },
  {
    id: 'medical-help',
    en: 'Took medical help',
    bn: 'চিকিৎসা সহায়তা নিয়েছিলাম',
  },
  { id: 'unsure', en: 'Not sure', bn: 'নিশ্চিত নই' },
];

/**
 * Red flags: any one of these (except none/unsure) means the summary
 * is medical-check-first, whatever else was answered. Wording is
 * deliberately about seeking evaluation, not about ruling anything
 * in or out.
 */
export const RED_FLAG_OPTIONS: ReflectionOption[] = [
  {
    id: 'chest-spread',
    en: 'Chest pain spreading to arm, jaw or back',
    bn: 'বুকের ব্যথা হাত, চোয়াল বা পিঠে ছড়িয়েছিল',
  },
  {
    id: 'fainted',
    en: 'I fainted / blacked out',
    bn: 'আমি অজ্ঞান হয়ে গিয়েছিলাম',
  },
  {
    id: 'severe-breathless',
    en: 'Breathlessness so bad I could not speak',
    bn: 'শ্বাসকষ্ট এতটাই ছিল যে কথা বলতে পারছিলাম না',
  },
  {
    id: 'weakness-speech',
    en: 'One-sided weakness or speech trouble',
    bn: 'শরীরের একদিকে দুর্বলতা বা কথা বলতে সমস্যা',
  },
  {
    id: 'new-worst',
    en: 'New, different, or worst-ever feeling',
    bn: 'নতুন, আলাদা, বা আগের সবচেয়ে খারাপ অনুভূতি',
  },
  { id: 'none', en: 'None of these', bn: 'এর কোনোটিই নয়' },
  { id: 'unsure', en: 'Not sure', bn: 'নিশ্চিত নই' },
];

export const RED_FLAG_IDS = RED_FLAG_OPTIONS.map((o) => o.id).filter(
  (id) => id !== 'none' && id !== 'unsure',
);

export type ReflectionAnswers = Omit<
  EpisodeReflection,
  'result' | 'reasons' | 'completedAt'
>;

export const emptyReflectionAnswers = (): ReflectionAnswers => ({
  onset: 'unsure',
  peak: 'unsure',
  duration: 'unsure',
  thoughts: [],
  thoughtText: '',
  triggers: [],
  actions: [],
  ending: 'unsure',
  similarBefore: 'unsure',
  redFlags: [],
});

export interface ReflectionEvaluation {
  result: ReflectionResult;
  /** Reason ids, most relevant first, capped for display. */
  reasons: string[];
}

/**
 * Qualitative evaluation. Internal tallies only decide which of the
 * three wordings fits the answers; no number ever leaves this module.
 */
export function evaluateReflection(
  answers: ReflectionAnswers,
  symptomCount: number,
): ReflectionEvaluation {
  const redFlags = answers.redFlags.filter((id) => RED_FLAG_IDS.includes(id));
  if (redFlags.length > 0) {
    return { result: 'medical-first', reasons: ['red-flag'] };
  }

  const panicReasons: string[] = [];
  const unclearReasons: string[] = [];

  if (answers.onset === 'sudden') panicReasons.push('sudden-onset');
  if (answers.onset === 'gradual') unclearReasons.push('gradual-onset');

  if (answers.peak === 'minutes') panicReasons.push('fast-peak');
  if (answers.peak === 'hour-plus') unclearReasons.push('slow-peak');

  if (answers.duration === 'under-10' || answers.duration === '10-30') {
    panicReasons.push('short-duration');
  }
  if (answers.duration === 'over-60') unclearReasons.push('long-duration');

  if (symptomCount >= 3) panicReasons.push('several-sensations');
  if (symptomCount === 1) unclearReasons.push('single-sensation');

  const fearThoughts = answers.thoughts.filter(
    (id) => id !== 'none' && id !== 'unsure',
  );
  if (fearThoughts.length > 0) panicReasons.push('fearful-thought');
  if (answers.thoughts.includes('none')) {
    unclearReasons.push('no-fearful-thought');
  }

  if (answers.similarBefore === 'yes') panicReasons.push('similar-before');
  if (answers.similarBefore === 'no') unclearReasons.push('first-time');

  if (answers.ending === 'faded' || answers.ending === 'helped') {
    panicReasons.push('passed-on-its-own');
  }
  if (answers.ending === 'still-going') unclearReasons.push('still-going');

  // Panic-like needs a clear pattern, not a single matching answer,
  // and must outweigh the mixed signals. Everything else is unclear.
  if (
    panicReasons.length >= 4 &&
    panicReasons.length > unclearReasons.length + 1
  ) {
    return { result: 'panic-like', reasons: panicReasons.slice(0, 4) };
  }
  const reasons = [...unclearReasons, ...panicReasons].slice(0, 4);
  return {
    result: 'unclear',
    reasons: reasons.length > 0 ? reasons : ['not-enough-detail'],
  };
}

export function completeReflection(
  answers: ReflectionAnswers,
  symptomCount: number,
  now: number,
): EpisodeReflection {
  const { result, reasons } = evaluateReflection(answers, symptomCount);
  return {
    ...answers,
    thoughtText: answers.thoughtText.trim().slice(0, 2000),
    result,
    reasons,
    completedAt: now,
  };
}

const ONSETS = ['sudden', 'gradual', 'unsure'];
const PEAKS = ['minutes', 'tens-of-minutes', 'hour-plus', 'unsure'];
const DURATIONS = ['under-10', '10-30', '30-60', 'over-60', 'unsure'];
const ENDINGS = ['faded', 'helped', 'still-going', 'unsure'];
const SIMILAR = ['yes', 'no', 'unsure'];
const RESULTS = ['panic-like', 'unclear', 'medical-first'];

const pick = (value: unknown, allowed: string[], fallback: string): string =>
  typeof value === 'string' && allowed.includes(value) ? value : fallback;

const idList = (value: unknown, options: ReflectionOption[]): string[] => {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(options.map((o) => o.id));
  return value.filter(
    (v): v is string => typeof v === 'string' && allowed.has(v),
  );
};

/**
 * Stored/imported reflections degrade safely: unknown enum values
 * become 'unsure', unknown chip ids drop, and a corrupt value yields
 * undefined instead of crashing history/report rendering.
 */
export function sanitizeReflection(
  value: unknown,
): EpisodeReflection | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const r = value as Record<string, unknown>;
  const answers: ReflectionAnswers = {
    onset: pick(r.onset, ONSETS, 'unsure') as ReflectionAnswers['onset'],
    peak: pick(r.peak, PEAKS, 'unsure') as ReflectionAnswers['peak'],
    duration: pick(
      r.duration,
      DURATIONS,
      'unsure',
    ) as ReflectionAnswers['duration'],
    thoughts: idList(r.thoughts, THOUGHT_OPTIONS),
    thoughtText:
      typeof r.thoughtText === 'string' ? r.thoughtText.slice(0, 2000) : '',
    triggers: idList(r.triggers, TRIGGER_OPTIONS),
    actions: idList(r.actions, ACTION_OPTIONS),
    ending: pick(r.ending, ENDINGS, 'unsure') as ReflectionAnswers['ending'],
    similarBefore: pick(
      r.similarBefore,
      SIMILAR,
      'unsure',
    ) as ReflectionAnswers['similarBefore'],
    redFlags: idList(r.redFlags, RED_FLAG_OPTIONS),
  };
  // Re-derive the result from the sanitized answers so a tampered or
  // stale stored result (e.g. panic-like alongside a red flag) can
  // never be displayed. Symptom count is unknown here; use the stored
  // reasons only as a hint for the sensations signal.
  const storedReasons = Array.isArray(r.reasons)
    ? r.reasons.filter((v): v is string => typeof v === 'string')
    : [];
  const symptomHint = storedReasons.includes('several-sensations')
    ? 3
    : storedReasons.includes('single-sensation')
      ? 1
      : 2;
  const derived = evaluateReflection(answers, symptomHint);
  const storedResult = pick(r.result, RESULTS, derived.result);
  const result =
    derived.result === 'medical-first'
      ? 'medical-first'
      : (storedResult as ReflectionResult);
  return {
    ...answers,
    result,
    reasons:
      result === derived.result ? derived.reasons : storedReasons.slice(0, 4),
    completedAt:
      typeof r.completedAt === 'number' && Number.isFinite(r.completedAt)
        ? r.completedAt
        : 0,
  };
}

export function optionLabel(
  options: ReflectionOption[],
  id: string,
  language: string,
): string {
  const found = options.find((o) => o.id === id);
  if (!found) return id;
  return language === 'bn' ? found.bn : found.en;
}

/** Display wording for evaluation reason ids (EN/BN). */
const REASON_LABELS: Record<string, [string, string]> = {
  'red-flag': [
    'You reported a warning sign that needs medical checking first.',
    'আপনি এমন একটি সতর্ক লক্ষণের কথা বলেছেন যার আগে চিকিৎসা পরীক্ষা দরকার।',
  ],
  'sudden-onset': ['It started suddenly.', 'এটি হঠাৎ শুরু হয়েছিল।'],
  'gradual-onset': ['It built up gradually.', 'এটি ধীরে ধীরে বেড়েছিল।'],
  'fast-peak': [
    'It peaked within minutes.',
    'কয়েক মিনিটের মধ্যেই এটি চরমে উঠেছিল।',
  ],
  'slow-peak': ['It took a long time to peak.', 'চরমে উঠতে অনেক সময় লেগেছিল।'],
  'short-duration': [
    'The worst part passed fairly quickly.',
    'সবচেয়ে খারাপ অংশটি মোটামুটি দ্রুত কেটে গিয়েছিল।',
  ],
  'long-duration': ['It lasted a long time.', 'এটি অনেকক্ষণ ধরে ছিল।'],
  'several-sensations': [
    'Several body sensations came together.',
    'শরীরের কয়েকটি অনুভূতি একসাথে এসেছিল।',
  ],
  'single-sensation': [
    'Mainly one sensation stood out.',
    'মূলত একটি অনুভূতিই বেশি ছিল।',
  ],
  'fearful-thought': [
    'A fearful thought came with it.',
    'এর সাথে একটি ভয়ের চিন্তা এসেছিল।',
  ],
  'no-fearful-thought': [
    'No clear fearful thought came with it.',
    'এর সাথে স্পষ্ট কোনো ভয়ের চিন্তা আসেনি।',
  ],
  'similar-before': [
    'You have felt something similar before.',
    'আগেও আপনি এমন অনুভূতি পেয়েছেন।',
  ],
  'first-time': ['This was new for you.', 'এটি আপনার জন্য নতুন ছিল।'],
  'passed-on-its-own': [
    'It eased without anything catastrophic happening.',
    'ভয়াবহ কিছু না ঘটেই এটি কমে গিয়েছিল।',
  ],
  'still-going': ['It had not fully settled yet.', 'এটি তখনও পুরোপুরি থামেনি।'],
  'not-enough-detail': [
    'There is not enough detail yet to tell — and that is okay.',
    'বোঝার মতো যথেষ্ট তথ্য এখনও নেই — আর সেটি ঠিক আছে।',
  ],
};

export function reflectionReasonLabel(id: string, language: string): string {
  const pair = REASON_LABELS[id];
  if (!pair) return id;
  return language === 'bn' ? pair[1] : pair[0];
}
