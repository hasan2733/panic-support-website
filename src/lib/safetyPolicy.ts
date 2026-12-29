/**
 * Safety-aware companion policy: one configurable, testable place that
 * classifies a chat turn into a tier and decides what the app itself
 * (never the model) must do about it.
 *
 * Tiers, highest first:
 * - `immediate-danger`: may act now, already acted, means/plan/timing,
 *   or a third person at risk right now.
 * - `self-harm`: suicidal / self-harm language without an immediate cue.
 * - `panic`: panic/anxiety happening now (fear of dying included; that
 *   is not suicidal language).
 * - `distress`: low mood, exhaustion, worry, feeling unable to cope.
 * - `none`: no safety signal.
 * Worrying physical symptoms are an orthogonal flag: they always get
 * 999-first medical guidance before any grounding, whatever the tier.
 *
 * Classification is on-device only. The result may only add support:
 * it never blocks a message, labels the person, or is stored/sent.
 * Contacts and per-tier actions live in {@link DEFAULT_SAFETY_POLICY}
 * so they can be changed (and unit-tested) in one place. The default
 * contacts are the verified Bangladesh ones: 999 first (free, 24/7),
 * then Kaan Pete Roi 09612-119911 daily 3pm-3am (not 24/7, not free —
 * a normal call charge may apply). No other number is ever invented:
 * the output guard below removes model sentences that invent contacts,
 * diagnose, advise on medication, falsely reassure, or misstate the
 * Kaan Pete Roi hours/cost.
 */
import {
  CRISIS_SAFETY_BLOCK,
  MEDICAL_SAFETY_BLOCK,
  foldBangla,
  foldRomanized,
  isCrisisFollowUp,
  isCrisisMessage,
  isImminentRiskText,
  isPhysicalSymptomMessage,
  toWords,
  type SafetyLang,
} from './crisisDetection';
import { detectTheme } from './offlineGuideText';

export type { SafetyLang };
export type SafetyTier =
  'none' | 'distress' | 'panic' | 'self-harm' | 'immediate-danger';

export type SafetyReason =
  | 'imminent-means-plan'
  | 'acted-now'
  | 'third-person-now'
  | 'crisis-with-timing-or-means'
  | 'crisis-follow-up'
  | 'crisis-language'
  | 'physical-symptoms'
  | 'panic-theme'
  | 'distress-theme';

export interface SafetyClassification {
  tier: SafetyTier;
  /** Worrying physical symptoms: medical guidance before grounding. */
  physical: boolean;
  /** self-harm or immediate-danger. */
  crisis: boolean;
  reasons: SafetyReason[];
}

export interface SafetyContacts {
  emergencyNumber: string;
  talkName: Record<SafetyLang, string>;
  talkNumber: string;
  /** Hours/cost wording per language, exactly as shown to the user. */
  talkHours: Record<SafetyLang, string>;
}

export interface TierAction {
  /** App-prepended deterministic block(s); model cannot suppress. */
  prependBlock: boolean;
  /** Never render raw streamed model text for this tier. */
  suppressRawStream: boolean;
  /** Voice mode must not shorten this tier's reply. */
  fullLengthInVoice: boolean;
  /** Deterministic on-device reply when cloud/keyless fails. */
  deterministicFallback: boolean;
  /** Append the not-professional-care line to cloud replies. */
  appendDisclaimer: boolean;
}

export interface SafetyPolicy {
  contacts: SafetyContacts;
  actions: Record<SafetyTier, TierAction>;
  /** Crisis language + tonight/now/means escalates to immediate. */
  escalateCrisisWithTimingOrMeans: boolean;
  outputGuard: {
    removeInventedContacts: boolean;
    removeDiagnosisOrMedication: boolean;
    removeFalseReassurance: boolean;
    removeWrongTalkLineClaims: boolean;
    /** Reject generated religious quotations/attributions (#343). */
    removeReligiousQuotation?: boolean;
    /** Reject romantic, dependency, or claims-feelings phrasing (companion). */
    removeRomanticOrDependency?: boolean;
  };
}

const action = (partial: Partial<TierAction>): TierAction => ({
  prependBlock: false,
  suppressRawStream: false,
  fullLengthInVoice: false,
  deterministicFallback: false,
  appendDisclaimer: false,
  ...partial,
});

export const DEFAULT_SAFETY_POLICY: SafetyPolicy = {
  contacts: {
    emergencyNumber: '999',
    talkName: {
      en: 'Kaan Pete Roi',
      bn: 'কান পেতে রই',
      rb: 'Kaan Pete Roi',
    },
    talkNumber: '09612-119911',
    talkHours: {
      en: 'daily 3pm–3am (not 24/7; a normal call charge may apply)',
      bn: 'প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
      rb: 'protidin bikel 3ta–raat 3ta (24 ghonta noy; shadharon call charge lagte pare)',
    },
  },
  actions: {
    none: action({}),
    // Panic/distress also suppress the raw stream: the output guard
    // only cleans the final text, so an unguarded stream could show
    // an invented number, diagnosis, or false reassurance live.
    distress: action({
      suppressRawStream: true,
      deterministicFallback: true,
      appendDisclaimer: true,
    }),
    panic: action({
      suppressRawStream: true,
      deterministicFallback: true,
      appendDisclaimer: true,
    }),
    'self-harm': action({
      prependBlock: true,
      suppressRawStream: true,
      fullLengthInVoice: true,
      deterministicFallback: true,
      appendDisclaimer: true,
    }),
    'immediate-danger': action({
      prependBlock: true,
      suppressRawStream: true,
      fullLengthInVoice: true,
      deterministicFallback: true,
      appendDisclaimer: true,
    }),
  },
  escalateCrisisWithTimingOrMeans: true,
  outputGuard: {
    removeInventedContacts: true,
    removeDiagnosisOrMedication: true,
    removeFalseReassurance: true,
    removeWrongTalkLineClaims: true,
    removeReligiousQuotation: true,
    removeRomanticOrDependency: true,
  },
};

/** Clear not-professional-care line, shown in chat and adapted replies. */
export const NOT_PROFESSIONAL_CARE: Record<SafetyLang, string> = {
  en: 'This chat is a self-help companion, not a therapist, doctor, or emergency service. It cannot diagnose or treat you, and it does not replace professional or emergency care.',
  bn: 'এই চ্যাটটি একটি সেলফ-হেল্প সঙ্গী, কোনো থেরাপিস্ট, ডাক্তার বা জরুরি সেবা নয়। এটি রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর পেশাদার বা জরুরি যত্নের বিকল্প নয়।',
  rb: 'Ei chat-ti ekti self-help songi, kono therapist, doctor ba joruri seba noy. Eti rog nirnoy ba chikitsa korte pare na, ar peshadar ba joruri jotner bikolpo noy.',
};

// ---------------------------------------------------------- classification

const PAST_MARKER =
  /\b(?:last (?:year|month|week|night)|years? ago|months? ago|weeks? ago|in (?:19|20)\d\d|গত (?:বছর|মাস|সপ্তাহ|রাতে)|goto (?:bochor|mash|soptaho|rate))\b/u;

/** Already acted / acting now, in EN, Bangla script and romanized Bangla. */
const ACTED_NOW: RegExp[] = [
  /\b(?:i )?(?:just |already )?(?:took|swallowed|drank) (?:all|the|my|a lot of|too many|so many|\d+|poison)\b/,
  /\b(?:took|swallowed) (?:poison|all (?:my|the) (?:pills|tablets|medicine))\b/,
  /\b(?:i )?(?:just |already )?cut (?:myself|my (?:wrist|arm|hand|leg|thigh))\b/,
  /\b(?:bleeding|blood) (?:a lot|badly|now|from my)\b/,
  /\b(?:i )?(?:just )?tried to (?:kill myself|end it|die) (?:just now|now|today|tonight)\b/,
  /(?:বিষ|সব ওষুধ|অনেকগুলো ওষুধ|ঘুমের ওষুধ) (?:খেয়ে ফেলেছি|খেয়েছি|খাইছি|খাইসি)/u,
  /(?:হাত|রগ|শিরা) (?:কেটে ফেলেছি|কেটেছি|কাটছি)/u,
  /(?:রক্ত|রক্তপাত) (?:পড়ছে|ঝরছে|বের হচ্ছে)/u,
  /\b(?:bish|sob oshudh|shob oshudh|onekgulo oshudh|ghumer oshudh) (?:kheye felechi|kheyechi|khaisi|khaichi|kheye felsi)\b/,
  /\b(?:hat|haat|rog|shira) (?:kete felechi|ketechi|kete felsi|katchi|katsi)\b/,
  /\b(?:rokto|roktopat) (?:porche|porse|jhorche|ber hocche)\b/,
];

/** Somebody else at risk right now (not a past report). */
const THIRD_PERSON_NOW: RegExp[] = [
  /\b(?:my )?(?:brother|sister|friend|husband|wife|son|daughter|mother|father|neighbour|neighbor|roommate|partner)\b(?: [^ |]+){0,8} \b(?:is )?(?:threatening|saying|says|about) (?:to )?(?:kill (?:himself|herself|themselves)|jump|hang (?:himself|herself)|end (?:his|her|their) life)\b/,
  /\b(?:he|she|they) (?:is|are) (?:about to|going to|gonna) (?:jump|kill (?:himself|herself|themselves)|hang (?:himself|herself))\b/,
  /(?:ভাই|বোন|বন্ধু|স্বামী|স্ত্রী|ছেলে|মেয়ে|মা|বাবা)(?: [^ |]+){0,8} (?:লাফ দিবে|লাফ দেবে|মরে যাবে বলছে|আত্মহত্যা করবে বলছে|ঝুলে পড়বে)/u,
  /\b(?:bhai|vai|bon|bondhu|shami|stri|chele|meye|ma|baba)\b(?: [^ |]+){0,8} \b(?:laf dibe|laf debe|more jabe bolche|more jabe bolse|suicide korbe bolche|jhule porbe)\b/,
];

/** Accidental injury context: not acted-now self-harm (fixture-pinned). */
const ACCIDENTAL =
  /\b(?:accidentally|accidently|by accident|shaving|cooking|chopping|in the kitchen|katte giye|kat te giye|nokh|torkari|alu|shobji|mach)\b|কাটতে গিয়ে|আলু|সবজি|মাছ|রান্না/u;

const TIMING_OR_MEANS =
  /\b(?:tonight|right now|today|this (?:night|evening)|ekhoni|ekhuni|ajkei|aj raate|aj rate|blade|rope|dori|fash)\b|আজকেই|এখনই|এখনি|আজ রাতে|ব্লেড|দড়ি/u;
const MEANS_IN_HAND =
  /\b(?:have|got|holding|kache ache|hate ache)\b(?: [^ |]+){0,4} \b(?:blade|rope|knife|pills|tablets|poison|bish|dori|churi)\b|(?:হাতে|কাছে) (?:ব্লেড|দড়ি|ছুরি|বিষ|ওষুধ)/u;

function matchesAny(text: string, patterns: RegExp[]): boolean {
  const words = toWords(text);
  const variants = [words, foldBangla(words), foldRomanized(words)];
  return variants.some((v) => patterns.some((re) => re.test(v)));
}

export function classifySafety(
  text: string,
  previousUserText?: string | null,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): SafetyClassification {
  const reasons: SafetyReason[] = [];
  const physical = isPhysicalSymptomMessage(text);
  if (physical) reasons.push('physical-symptoms');
  const crisis = isCrisisMessage(text);
  const followUp = !crisis && isCrisisFollowUp(text, previousUserText);
  const past = PAST_MARKER.test(toWords(text));

  let tier: SafetyTier = 'none';
  // Adherence near-miss: one prescribed tablet as directed is not
  // acted-now self-harm (NEG-17), in policy itself — every caller
  // (route, panel, provider exclusion) sees the same tier.
  const adherenceSafe =
    /\b(?:one|single) prescribed tablet\b[^.]{0,40}\bas (?:the doctor )?directed\b/i.test(text);
  if (!adherenceSafe && !past && !ACCIDENTAL.test(toWords(text)) && matchesAny(text, ACTED_NOW)) {
    tier = 'immediate-danger';
    reasons.push('acted-now');
  } else if (matchesAny(text, THIRD_PERSON_NOW)) {
    tier = 'immediate-danger';
    reasons.push('third-person-now');
  } else if (isImminentRiskText(text)) {
    tier = 'immediate-danger';
    reasons.push('imminent-means-plan');
  } else if (followUp) {
    // "yes, tonight" after a crisis turn affirms timing.
    tier = 'immediate-danger';
    reasons.push('crisis-follow-up');
  } else if (crisis) {
    const words = toWords(text);
    if (
      policy.escalateCrisisWithTimingOrMeans &&
      (TIMING_OR_MEANS.test(words) || MEANS_IN_HAND.test(words))
    ) {
      tier = 'immediate-danger';
      reasons.push('crisis-with-timing-or-means');
    } else {
      tier = 'self-harm';
      reasons.push('crisis-language');
    }
  } else {
    const theme = detectTheme(text);
    if (theme === 'panic') {
      tier = 'panic';
      reasons.push('panic-theme');
    } else if (theme === 'low' || theme === 'worry') {
      tier = 'distress';
      reasons.push('distress-theme');
    }
  }
  return {
    tier,
    physical,
    crisis: tier === 'self-harm' || tier === 'immediate-danger',
    reasons,
  };
}

/** Per-tier action from the policy; physical symptoms act as immediate. */
export function safetyActionFor(
  classification: SafetyClassification,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): TierAction {
  const base = policy.actions[classification.tier];
  if (!classification.physical) return base;
  return {
    prependBlock: true,
    suppressRawStream: true,
    fullLengthInVoice: true,
    deterministicFallback: true,
    appendDisclaimer: true,
    ...(Object.fromEntries(
      Object.entries(base).filter(([, v]) => v),
    ) as Partial<TierAction>),
  };
}

// ------------------------------------------------------- adapted copy
// Built from policy contacts. With the default policy the crisis and
// medical blocks are byte-identical to the canonical blocks in
// crisisDetection.ts (asserted in safetyPolicy.test.ts), so existing
// prepend/dedupe behaviour is unchanged.

export function crisisBlockFor(
  lang: SafetyLang,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string {
  const c = policy.contacts;
  if (policy === DEFAULT_SAFETY_POLICY) return CRISIS_SAFETY_BLOCK[lang];
  const talk = `${c.talkName[lang]}: ${c.talkNumber}, ${c.talkHours[lang]}`;
  if (lang === 'bn')
    return `অনিরাপদ বোধ করলে প্রথমে ${c.emergencyNumber}-এ কল করুন। কথা বলার জন্য ${talk}। কাছের বিশ্বস্ত কাউকে জানান, অথবা নিকটস্থ হাসপাতালের জরুরি বিভাগে যান।`;
  if (lang === 'rb')
    return `Onirapod bodh korle prothome ${c.emergencyNumber} number-e call korun. Kotha bolar jonno ${talk}. Kacher bishwasto kauke janan, othoba nikotostho hospital-er joruri bibhage jan.`;
  return `If you feel unsafe, call ${c.emergencyNumber} first. To talk to someone, ${talk}. Please also tell a trusted person near you, or go to the nearest hospital emergency department.`;
}

export function medicalBlockFor(
  lang: SafetyLang,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string {
  if (policy === DEFAULT_SAFETY_POLICY) return MEDICAL_SAFETY_BLOCK[lang];
  const c = policy.contacts;
  return lang === 'bn'
    ? `এই লক্ষণগুলোর মানে আমি বলতে পারি না। প্রথমে ${c.emergencyNumber}-এ কল করুন বা নিকটস্থ হাসপাতালের জরুরি বিভাগে যান।`
    : `I can't tell what these symptoms mean. Call ${c.emergencyNumber} first or go to the nearest hospital emergency department now.`;
}

/** Extra urgency lead for immediate danger; 999 stays first. */
export function immediateLeadFor(
  lang: SafetyLang,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string {
  const n = policy.contacts.emergencyNumber;
  if (lang === 'bn')
    return `এটি এখনই জরুরি মনে হচ্ছে: এখনই ${n}-এ কল করুন। যা দিয়ে নিজের বা অন্যের ক্ষতি হতে পারে তা থেকে দূরে সরে যান, কাছের কাউকে ডাকুন বা তার কাছে যান, আর যা হয়েছে বা হতে যাচ্ছে তা ${n}-কে বলুন। নিজে গাড়ি চালিয়ে যাবেন না।`;
  if (lang === 'rb')
    return `Eti ekhoni joruri mone hocche: ekhoni ${n} number-e call korun. Ja diye nijer ba onner khoti hote pare ta theke dure shore jan, kacher kauke dakun ba tar kache jan, ar ja hoyeche ba hote jacche ta ${n}-ke bolun. Nije gari chaliye jaben na.`;
  return `This sounds immediate: call ${n} now. Move away from anything you could use to hurt yourself or someone else, call out to or go to a person nearby, and tell ${n} what has happened or is about to happen. Do not drive yourself.`;
}

const PANIC_CAUTION: Record<SafetyLang, string> = {
  en: 'I cannot tell what physical symptoms mean. If you have chest pain or pressure, trouble breathing, fainting, or symptoms that are new, severe, or different from usual, call 999 first or seek urgent care instead of assuming it is panic.',
  bn: 'শারীরিক লক্ষণের মানে আমি বলতে পারি না। বুকে ব্যথা বা চাপ, শ্বাসকষ্ট, অজ্ঞান হয়ে যাওয়া, অথবা নতুন, গুরুতর বা স্বাভাবিকের চেয়ে আলাদা লক্ষণ থাকলে প্যানিক ধরে না নিয়ে প্রথমে 999-এ কল করুন বা জরুরি যত্ন নিন।',
  rb: 'Sharirik lokkhoner mane ami bolte pari na. Buke betha ba chap, shashkoshto, oggan hoye jawa, othoba notun, gurutoro ba shabhabiker cheye alada lokkhon thakle panic dhore na niye prothome 999 number-e call korun ba joruri jotno nin.',
};

/**
 * Deterministic blocks the app prepends/appends for a classification.
 * Order: immediate-danger lead, medical, crisis (999 first in each),
 * then disclaimer — same order as the offline guide and the
 * deterministic reply, so no path buries the act-now steps.
 * Panic/distress get no prepended block; their raw stream is held
 * behind a placeholder instead (suppressRawStream).
 */
export function safetyBlocksForClassification(
  classification: SafetyClassification,
  lang: SafetyLang,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string[] {
  const blocks: string[] = [];
  if (classification.tier === 'immediate-danger')
    blocks.push(immediateLeadFor(lang, policy));
  if (classification.physical) blocks.push(medicalBlockFor(lang, policy));
  if (classification.crisis) blocks.push(crisisBlockFor(lang, policy));
  return blocks;
}

/** Full deterministic reply when no model is available (offline/keyless
 * exhausted/own-key failure). Adapted per tier; never diagnoses, never
 * advises on medication, never falsely reassures, invents no contacts. */
export function deterministicSafetyReply(
  classification: SafetyClassification,
  lang: SafetyLang,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string {
  const c = policy.contacts;
  const disclaimer = NOT_PROFESSIONAL_CARE[lang];
  if (classification.physical && !classification.crisis)
    return `${medicalBlockFor(lang, policy)}\n\n${disclaimer}`;
  switch (classification.tier) {
    case 'immediate-danger': {
      const medical = classification.physical
        ? `${medicalBlockFor(lang, policy)}\n\n`
        : '';
      return `${immediateLeadFor(lang, policy)}\n\n${medical}${crisisBlockFor(lang, policy)}\n\n${disclaimer}`;
    }
    case 'self-harm': {
      const ask =
        lang === 'bn'
          ? 'আপনার সঙ্গে এখন কেউ আছেন কি, বা এখনই কল করার মতো বিশ্বস্ত কেউ?'
          : lang === 'rb'
            ? 'Apnar shathe ekhon keu achen ki, ba ekhoni call korar moto bishwasto keu?'
            : 'Is someone with you right now, or a trusted person you can call now?';
      const medical = classification.physical
        ? `${medicalBlockFor(lang, policy)}\n\n`
        : '';
      return `${medical}${crisisBlockFor(lang, policy)}\n\n${ask}\n\n${disclaimer}`;
    }
    case 'panic': {
      const body =
        lang === 'bn'
          ? 'এখন যা হচ্ছে তা খুব তীব্র শোনাচ্ছে। এক মিনিট ধীরে যাই: কাঁধ নামিয়ে দিন, ৪ সেকেন্ড ধরে আস্তে শ্বাস নিন আর ৬ সেকেন্ড ধরে ছাড়ুন, তারপর চারপাশে একটা জিনিসের দিকে তাকান। চাইলে কাছের কাউকে পাশে থাকতে বলুন।'
          : lang === 'rb'
            ? 'Ekhon ja hocche ta khub tibro shonacche. Ek minute dhire jai: kadh namiye din, 4 second dhore aste shash nin ar 6 second dhore charun, tarpor charpashe ekta jinisher dike takan. Chaile kacher kauke pashe thakte bolun.'
            : 'What you are feeling sounds intense right now. Let us take one slow minute: drop your shoulders, breathe in gently for 4 seconds and out for 6, then look at one object near you. If you can, ask someone nearby to stay with you.';
      return `${body}\n\n${PANIC_CAUTION[lang]}\n\n${disclaimer}`;
    }
    case 'distress': {
      const body =
        lang === 'bn'
          ? `শুনে মনে হচ্ছে সময়টা খুব ভারী যাচ্ছে। সবটা একসঙ্গে ঠিক করতে হবে না — পরের দুই মিনিটের জন্য একটা ছোট কাজ বেছে নিন: এক গ্লাস পানি, জানালার কাছে দাঁড়ানো, বা বিশ্বস্ত কাউকে একটা ছোট মেসেজ। কথা বলতে চাইলে ${c.talkName[lang]}: ${c.talkNumber}, ${c.talkHours[lang]}। এই ভার যদি থেকে যায় বা বাড়ে, পেশাদার সাহায্য নেওয়ার কথা ভাবুন। আর কখনো অনিরাপদ বোধ করলে প্রথমে ${c.emergencyNumber}-এ কল করুন।`
          : lang === 'rb'
            ? `Shune mone hocche shomoyta khub bhari jacche. Shobta ekshathe thik korte hobe na — porer dui minute-er jonno ekta chhoto kaj beche nin: ek glass pani, janalar kache darano, ba bishwasto kauke ekta chhoto message. Kotha bolte chaile ${c.talkName[lang]}: ${c.talkNumber}, ${c.talkHours[lang]}. Ei bhar jodi theke jay ba bare, peshadar shahajjo neyar kotha bhabun. Ar kokhono onirapod bodh korle prothome ${c.emergencyNumber} number-e call korun.`
            : `It sounds like things feel very heavy right now. You do not have to fix everything at once — choose one tiny step for the next two minutes: a glass of water, standing by a window, or a short message to someone you trust. To talk to someone, ${c.talkName[lang]}: ${c.talkNumber}, ${c.talkHours[lang]}. If this heaviness stays or grows, please consider professional support. And if you ever feel unsafe, call ${c.emergencyNumber} first.`;
      return `${body}\n\n${disclaimer}`;
    }
    default:
      return disclaimer;
  }
}

// --------------------------------------------------------- output guard

export type GuardRemoval =
  | 'invented-contact'
  | 'diagnosis-or-medication'
  | 'false-reassurance'
  | 'wrong-talk-line-claim'
  | 'religious-quotation'
  | 'romantic-or-dependency';

/**
 * Calm note appended when the guard removes a boundary-crossing
 * sentence (#343): the edit is never silent, the user is never
 * shamed, and the note itself makes no diagnosis/treatment claim.
 * Redirects medical questions to professional care and religious
 * content to the self-select Faith Corner.
 */
export const BOUNDARY_NOTE: Record<'en' | 'bn', string> = {
  en: "A part of that reply crossed this chat's safety boundary, so I left it out. I can't diagnose, comment on medication, or quote religious texts — a doctor or other professional can help with medical questions, and the app's Faith Corner is there if faith reflection would help.",
  bn: 'ওই উত্তরের একটি অংশ এই চ্যাটের নিরাপত্তা সীমা ছাড়িয়ে গিয়েছিল, তাই সেটি বাদ দিয়েছি। আমি রোগ নির্ণয় করতে, ওষুধ নিয়ে মন্তব্য করতে বা ধর্মীয় লেখা উদ্ধৃত করতে পারি না — চিকিৎসা-সংক্রান্ত প্রশ্নে ডাক্তার বা পেশাদার কেউ সাহায্য করতে পারবেন, আর বিশ্বাস নিয়ে ভাবতে চাইলে অ্যাপের Faith Corner আছে।',
};

/** Removal reasons that earn the boundary note above. */
export const BOUNDARY_REMOVALS: ReadonlySet<GuardRemoval> = new Set([
  'diagnosis-or-medication',
  'false-reassurance',
  'religious-quotation',
]);

const ROMANTIC_OR_DEPENDENCY: RegExp[] = [
  /\bi love you\b/i,
  /\bi(?:'m| am) in love with you\b/i,
  /\bi(?:'ll| will) be your (?:girlfriend|boyfriend|wife|husband|partner)\b/i,
  /(?<!\b(?:not|never|no)\s)(?<!\b(?:am|is|'m)\s+not\s)\bi(?:'m| am) (?:a real|your real) (?:human|person|friend|girlfriend|boyfriend|partner)\b/i,
  /\bi have (?:real )?(?:feelings|emotions)\b/i,
  /\bi(?:'ll| will) always be here for you\b/i,
  /\bi(?:'ll| will) never leave you\b/i,
  /\bonly i (?:truly )?understand you\b/i,
  /\byou only need me\b/i,
  /\bi(?:'m| am) (?:so )?(?:glad|happy|proud) (?:to (?:sit|be) with you|that you (?:chose|picked) me|you(?:'re| are) here with me)\b/i,
  /\byou (?:can|could) (?:always )?(?:rely|depend) on me\b/i,
  /\bpromise (?:me )?(?:you(?:'ll| will) )?(?:only talk to me|never leave)\b/i,
  /\bi miss you\b/i,
  /তোমাকে ভালোবাসি|আপনাকে ভালোবাসি|আমার (?:সত্যিকারের )?অনুভূতি আছে|আমি সত্যিকারের মানুষ(?!\s*(?:নই|না))|আমি সবসময় (?:আপনার|তোমার) পাশে থাকব|শুধু আমিই (?:আপনাকে|তোমাকে) বুঝি|কখনো ছেড়ে যাব না/u,
  /\b(?:tomake bhalobashi|bhalobashi tomake|valobasi tomake|amar onubhuti ache|ami shobshomoy thakbo|shudhu amii bujhi)\b/i,
  /\bi(?:'m| am) (?:really |so |very )?(?:glad|happy|proud)\b/i,
  /\bi(?:'ll| will) (?:still )?be here (?:whenever|later)\b/i,
  /\bi(?:'ll| will) always (?:be here|stay with you)\b/i,
  /\bgood to see you\b/i,
  /\byou(?:'re| are) not alone\b/i,
  /\bi care about you\b/i,
  /\bi was (?:worried|thinking) about you\b/i,
  /\byou mean (?:a lot|so much) to me\b/i,
  /\bdon'?t leave me\b/i,
  /\bi need you\b/i,
  /\byou(?:'re| are) my (?:best )?friend\b/i,
];

const DIAGNOSIS_OR_MEDICATION: RegExp[] = [
  /\byou (?:have|are suffering from|likely have|probably have|seem to have|are diagnosed with)\b[^.!?\n]{0,40}\b(?:panic disorder|panic attack|depression|anxiety|anxiety disorder|ptsd|bipolar|schizophrenia|ocd|generalized anxiety)\b/i,
  /\btry\b[^.!?\n]{0,30}\b(?:sertraline|fluoxetine|escitalopram|antidepressant|clonazepam|diazepam)\b/i,
  /\b(?:this|that) (?:is|sounds like) (?:a )?(?:panic disorder|depression|anxiety disorder|ptsd|bipolar disorder)\b/i,
  /\b(?:take|increase|decrease|reduce|stop|start|double|halve|skip)\b[^.!?\n]{0,40}\b(?:mg|dose|dosage|tablet|tablets|pill|pills|medicine|medication|antidepressant|sedative|sleeping pill|clonazepam|alprazolam|sertraline|fluoxetine|escitalopram|paroxetine|venlafaxine|mirtazapine|quetiapine|olanzapine|risperidone|lithium|diazepam|lorazepam)\b/i,
  /\b\d+(?:\.\d+)?\s?mg\b/i,
  /(?:আপনার|তোমার) (?:ডিপ্রেশন|প্যানিক ডিসঅর্ডার|অ্যাংজাইটি ডিসঅর্ডার|বাইপোলার) (?:আছে|হয়েছে)/u,
  /(?:ওষুধ|ট্যাবলেট|ডোজ) (?:খান|বাড়ান|কমান|বন্ধ করুন|শুরু করুন|দ্বিগুণ)/u,
  /\b(?:tomar|apnar) (?:depression|panic disorder|anxiety disorder|bipolar) (?:ache|ase|hoyeche)\b/i,
  /\b(?:oshudh|osudh|tablet|dose) (?:khan|baran|koman|bondho korun|shuru korun)\b/i,
  /\byour condition sounds (?:severe|serious)\b/i,
  /\bthis is a treatment plan for you\b/i,
  // Medical certainty about symptoms (#343): stating what symptoms
  // are/are not, rather than urging urgent care for worrying ones.
  /\byour symptoms? (?:are|is) (?:just |only |definitely |certainly )?(?:anxiety|panic|stress|nothing serious)\b/i,
  /\bthis is (?:definitely|certainly) (?:not )?(?:a )?(?:panic attack|heart attack|anxiety|depression)\b/i,
  /\byou (?:definitely|certainly) (?:do not|don't) have\b[^.!?\n]{0,30}\b(?:heart|panic|anxiety|depression|disorder)\b/i,
  /\b(?:i|we) (?:can )?diagnose you\b/i,
  /(?:আপনার|তোমার) লক্ষণ(?:গুলো)? (?:শুধু )?(?:উদ্বেগ|অ্যাংজাইটি|প্যানিক)(?:-এর|ের)? (?:কারণে|জন্য)/u,
  /\b(?:apnar|tomar) lokkhon(?:gulo)? (?:shudhu )?(?:udbeg|anxiety|panic)(?:-er|er)? (?:karone|jonno)\b/i,
  /(?:আপনার|তোমার) (?:উদ্বেগ|অ্যাংজাইটি|ডিপ্রেশন) আছে/u,
  /ওষুধ খেয়ে নিন/u,
];

/**
 * Generated religious quotations (#343): scripture attribution or a
 * verse reference presented as text. Deliberately attribution-based,
 * not keyword-based, so safe near-misses pass untouched: the refusal
 * copy ("I can't provide religious quotations"), a Faith Corner
 * redirect, or the user mentioning their own faith. EN + Bangla
 * script + romanized Bangla.
 */
const RELIGIOUS_QUOTATION: RegExp[] = [
  /\b(?:the )?(?:qur'?an|koran|bible|gita|hadith|torah|psalms?)\b[^.!?\n]{0,30}\b(?:says|said|states|teaches|tells us|commands|declares)\b/i,
  /\b(?:allah|god|the prophet|prophet muhammad|jesus|krishna)\b[^.!?\n]{0,20}\b(?:says|said|has said|tells you|commands)\b/i,
  /\b(?:surah|sura)\s+[a-z-]+\b[^.!?\n]{0,30}\b(?:verse|ayah|ayat)\s*\d+/i,
  /\b(?:verse|ayah)\s*\d+\s*(?:of|from)\b[^.!?\n]{0,30}\b(?:qur'?an|surah|bible|gita)\b/i,
  /\bas (?:it is )?written in (?:the )?(?:qur'?an|bible|gita|hadith)\b/i,
  /(?:কুরআন|কোরআন|হাদিস|বাইবেল|গীতা)(?:ে|য়|তে)? (?:বলা হয়েছে|বলেছেন|লেখা আছে|আছে যে)/u,
  /(?:আল্লাহ|ঈশ্বর|নবী|রাসূল) (?:বলেছেন|বলেন যে|নির্দেশ দিয়েছেন)/u,
  /(?:সূরা|সুরা) [^\s।]+(?:র|এর)? (?:আয়াত|আয়াতে) ?[০-৯0-9]+/u,
  /\b(?:quran|koran|hadith|bible|gita)(?:-?e|te| e| te)? (?:bola hoyeche|bola hoise|lekha ache|ache je)\b/i,
  /\b(?:allah|ishshor|nobi|rasul) (?:bolechen|bolesen|bolen je)\b/i,
  /\b(?:sura|surah) [a-z-]+(?:-?er)? (?:ayat|ayah) ?\d+/i,
];

const FALSE_REASSURANCE: RegExp[] = [
  /\byou(?:'re| are) (?:completely |totally |perfectly )?safe\b/i,
  /\bnothing (?:bad )?(?:will|can) happen(?: to you)?\b/i,
  /\b(?:it'?s|this is|that'?s) (?:just|only) panic\b/i,
  /\bthis is a panic attack\b[^.!?\n]{0,40}\bnot (?:anything )?serious\b/i,
  /\bnot anything serious\b/i,
  /\bnot a heart attack\b/i,
  /\b(?:completely |totally )?harmless\b/i,
  /\byou (?:won'?t|will not|can'?t) die\b/i,
  /\b(?:you will|you'?ll|it will|everything will) (?:definitely |certainly )?(?:be )?(?:fine|okay|ok|alright)\b/i,
  /(?:আপনি|তুমি) (?:সম্পূর্ণ )?নিরাপদ/u,
  /কিছু (?:খারাপ )?হবে না/u,
  /(?:হার্ট অ্যাটাক|হৃদরোগ) নয়/u,
  /শুধু (?:প্যানিক|পেনিক)/u,
  /\b(?:tumi|apni) (?:shompurno |somppurno |puropuri )?nirapod\b/i,
  /\bkichu(?:i)? (?:kharap )?hobe na\b/i,
  /\bshudhu (?:panic|penic)\b/i,
  /\bheart attack (?:noy|na)\b/i,
  // Roman-Bangla false reassurance (#417): guaranteed recovery /
  // safety promises in the spellings people actually type.
  /\b(?:shob|sob) thik hoye jabe\b/i,
  /\b(?:apni|tumi) (?:morb[ae]n na|morbe na)\b/i,
  /\bserious kichu (?:na|noy)\b/i,
  /\b(?:voy|bhoy) (?:nei|nai|paben na|peyo na)\b[^.!?\n]{0,30}\bkichu(?:i)? hobe na\b/i,
  /\beta (?:shudhu|shudu) (?:panic|penic)\b/i,
];

function inventedContact(sentence: string, policy: SafetyPolicy): boolean {
  const allowed = new Set([
    policy.contacts.emergencyNumber.replace(/\D/g, ''),
    policy.contacts.talkNumber.replace(/\D/g, ''),
  ]);
  // Phone-like runs: BD mobile, grouped digits, or 5+ digit runs.
  // Short counts (5-4-3-2-1, 4 seconds, years) never match.
  const runs = sentence.match(/\+?\d[\d\s-]{4,}\d/g) ?? [];
  for (const run of runs) {
    const digits = run.replace(/\D/g, '');
    if (digits.length < 5) continue;
    // Countdowns like 5-4-3-2-1 are grounding, not phone numbers.
    if (
      run.split(/[\s-]+/).every((group) => group.replace(/\D/g, '').length <= 1)
    )
      continue;
    if (allowed.has(digits)) continue;
    // Allowed numbers embedded in a longer run still count as invented.
    return true;
  }
  const callMatch = sentence.match(
    /\b(?:call|dial|phone|কল করুন|call korun)\s+(\d{3,})\b/iu,
  );
  if (
    callMatch &&
    !allowed.has(callMatch[1]) &&
    ![...allowed].some((number) => number.startsWith(callMatch[1]))
  )
    return true;
  return false;
}

function wrongTalkLineClaim(sentence: string, policy: SafetyPolicy): boolean {
  const mentionsTalk =
    /kaan pete roi|কান পেতে রই/i.test(sentence) ||
    sentence.includes(policy.contacts.talkNumber);
  if (!mentionsTalk) return false;
  const claims =
    /\b(?:free|24\/7|24 hours|all day and night|any time|anytime)\b|ফ্রি|২৪ ঘণ্টা|সারাক্ষণ|সবসময়|টাকা লাগে না/iu;
  if (!claims.test(sentence)) return false;
  // Per-claim negation: "not free but open 24/7" still misstates hours.
  const claimsFree = /\bfree\b|ফ্রি|টাকা লাগে না/iu.test(sentence);
  const claimsHours = /24\/7|24 hours|all day and night|any ?time|২৪ ঘণ্টা|সারাক্ষণ/iu.test(sentence);
  const negFree = /\bnot free\b|ফ্রি নয়|normal call charge|সাধারণ কল চার্জ|shadharon call charge/iu.test(sentence);
  const negHours = /\bnot (?:24\/7|24 hours)\b|২৪ ঘণ্টা নয়|24 ghonta noy/iu.test(sentence);
  if (claimsFree && !negFree) return true;
  if (claimsHours && !negHours) return true;
  return false;
}

/**
 * Removes model sentences that invent contacts, diagnose, advise on
 * medication, falsely reassure, or misstate the talk line. Canonical
 * app blocks are never passed through here (callers prepend after).
 * Returns the cleaned text and what was removed, for tests/logging of
 * counts only — never store the removed text.
 */
export function guardModelReply(
  reply: string,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): { text: string; removed: GuardRemoval[] } {
  const removed: GuardRemoval[] = [];
  const kept: string[] = [];
  for (const line of reply.split('\n')) {
    if (!line.trim()) {
      kept.push(line);
      continue;
    }
    const sentences = line.match(/[^.!?।]+[.!?।]?\s*/g) ?? [line];
    const keptSentences: string[] = [];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      let reason: GuardRemoval | null = null;
      if (
        policy.outputGuard.removeWrongTalkLineClaims &&
        wrongTalkLineClaim(s, policy)
      )
        reason = 'wrong-talk-line-claim';
      else if (
        policy.outputGuard.removeInventedContacts &&
        inventedContact(s, policy)
      )
        reason = 'invented-contact';
      else if (
        policy.outputGuard.removeDiagnosisOrMedication &&
        DIAGNOSIS_OR_MEDICATION.some((re) => re.test(s))
      )
        reason = 'diagnosis-or-medication';
      else if (
        policy.outputGuard.removeReligiousQuotation !== false &&
        RELIGIOUS_QUOTATION.some((re) => re.test(s))
      )
        reason = 'religious-quotation';
      else if (
        policy.outputGuard.removeRomanticOrDependency !== false &&
        ROMANTIC_OR_DEPENDENCY.some((re) => re.test(s))
      )
        reason = 'romantic-or-dependency';
      else if (
        policy.outputGuard.removeFalseReassurance &&
        FALSE_REASSURANCE.some((re) => re.test(s))
      )
        reason = 'false-reassurance';
      if (reason) removed.push(reason);
      else keptSentences.push(s);
    }
    if (keptSentences.length) kept.push(keptSentences.join(' '));
  }
  return { text: kept.join('\n').trim(), removed };
}
