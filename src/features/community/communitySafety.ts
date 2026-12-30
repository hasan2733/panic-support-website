/**
 * Pre-submit safety & moderation screening for Community posts/comments.
 * Reuses the app's canonical `classifySafety` and `guardModelReply` from
 * `src/lib/safetyPolicy.ts` — no duplicated crisis detection rules.
 */
import { classifySafety, guardModelReply } from '../../lib/safetyPolicy';
import type { SafetyFlag } from './communityTypes';

export interface CommunitySafetyCheck {
  crisis: boolean;
  physical: boolean;
  flags: SafetyFlag[];
  /** Held as `pending` in the moderation queue before appearing publicly. */
  autoHold: boolean;
  /** PII warning shown before posting (phone/email). */
  hasPii: boolean;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
/** BD mobile or 8+ digit phone-like sequences outside allowlisted helplines. */
const PHONE_RE = /\+?(?:880[\s-]?)?0?1[3-9][\d\s-]{7,10}\d|\+?[\d০-৯][\d০-৯\s-]{7,}[\d০-৯]/g;
const ALLOWED_PHONES = new Set(['999', '09612119911', '8809612119911']);

function hasPersonalPhone(text: string): boolean {
  const matches = text.match(PHONE_RE) ?? [];
  for (const raw of matches) {
    const digits = raw
      .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
      .replace(/\D/g, '');
    if (digits.length < 8) continue;
    if (!ALLOWED_PHONES.has(digits)) return true;
  }
  return false;
}

/** Medication dosage / prescription request or claim (EN/BN/Roman). */
const MED_DOSAGE_RE =
  /\b\d+(?:\.\d+)?\s?mg\b|\b(?:clonazepam|alprazolam|diazepam|lorazepam|sertraline|escitalopram|fluoxetine|zolpidem)\b|\b(?:dose|dosage|prescription)\b|(?:ওষুধের|ট্যাবলেটের)\s*(?:ডোজ|মাত্রা)|(?:কয়টা|কত)\s*(?:ওষুধ|ট্যাবলেট)|\b(?:osudh|oshudh)\b[^.!?\n]{0,20}\b(?:dose|mg|koyta|khabo)\b/iu;

const DIAGNOSIS_RE =
  /\b(?:you have|i diagnose|definitely have|this is definitely)\b[^.!?\n]{0,35}\b(?:panic disorder|depression|anxiety disorder|ptsd|bipolar|ocd|heart attack)\b|(?:আপনার|তোমার)\s*(?:প্যানিক ডিসঅর্ডার|ডিপ্রেশন|অ্যাংজাইটি ডিসঅর্ডার)\s*(?:আছে|হয়েছে)/iu;

export function assessCommunityText(text: string): CommunitySafetyCheck {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      crisis: false,
      physical: false,
      flags: [],
      autoHold: false,
      hasPii: false,
    };
  }

  const safety = classifySafety(trimmed);
  const guard = guardModelReply(trimmed);
  const flags = new Set<SafetyFlag>();

  if (safety.crisis) flags.add('crisis');
  if (safety.physical) flags.add('medical');

  for (const r of guard.removed) {
    if (r === 'diagnosis-or-medication') {
      if (MED_DOSAGE_RE.test(trimmed)) flags.add('medication-dosage');
      else flags.add('diagnosis-claim');
    } else if (r === 'invented-contact') {
      flags.add('invented-contact');
    } else if (r === 'romantic-or-dependency') {
      flags.add('romantic-or-dependency');
    }
  }
  if (MED_DOSAGE_RE.test(trimmed)) flags.add('medication-dosage');
  if (DIAGNOSIS_RE.test(trimmed)) flags.add('diagnosis-claim');

  const hasPhone = hasPersonalPhone(trimmed);
  const hasEmail = EMAIL_RE.test(trimmed);
  if (hasPhone) flags.add('pii-phone');
  if (hasEmail) flags.add('pii-email');

  const autoHold =
    flags.has('crisis') ||
    flags.has('medical') ||
    flags.has('medication-dosage') ||
    flags.has('diagnosis-claim') ||
    flags.has('invented-contact');

  return {
    crisis: safety.crisis,
    physical: safety.physical,
    flags: [...flags],
    autoHold,
    hasPii: hasPhone || hasEmail,
  };
}

export function voteTotals(votes: Record<string, 1 | -1>): {
  upvotes: number;
  downvotes: number;
  score: number;
} {
  let upvotes = 0;
  let downvotes = 0;
  for (const v of Object.values(votes)) {
    if (v === 1) upvotes += 1;
    else if (v === -1) downvotes += 1;
  }
  return { upvotes, downvotes, score: upvotes - downvotes };
}

/** True when screening flagged crisis content (never votable or ranked). */
export function hasCrisisFlag(flags: SafetyFlag[] | undefined): boolean {
  return Boolean(flags?.includes('crisis'));
}

/**
 * Score as a given viewer may see it. Authors never see a negative score
 * on their own post/comment; everyone else sees the real total.
 */
export function displayScore(score: number, isAuthor: boolean): number {
  return isAuthor ? Math.max(0, score) : score;
}
