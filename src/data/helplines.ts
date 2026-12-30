/**
 * Verified Bangladesh helplines shown as predefined emergency contacts.
 *
 * Verification policy (full pass 2026-12-26; rechecked 2026-12-28): a
 * number is included only when a source we could actually read states
 * the number, and its hours/cost are labelled exactly as honestly as
 * that source allows. Where a source does not state cost or hours, the
 * label says so instead of guessing. Numbers we could NOT verify are
 * omitted on purpose — see the omitted list at the bottom of this file.
 *
 * Sources per entry are in `sourceUrl` and the comment above it.
 * Hours and charges can change; the UI tells people to fall back to
 * 999 if a line is closed or unanswered.
 */

import type { VerificationMethod } from '../types';

export type HelplineCategory =
  | 'emergency'
  | 'emotional-support'
  | 'mental-health'
  | 'health-advice'
  | 'women-children'
  | 'children'
  | 'hospital';

export interface LocalizedText {
  en: string;
  bn: string;
}

/**
 * Machine-readable opening hours (#475), Asia/Dhaka. Present ONLY
 * where the entry's source states the hours (same verification as
 * the human-readable `hours` text). Absent = unknown/unverified:
 * the UI shows no open/closed badge rather than guessing.
 */
export type HelplineHours =
  | { kind: '24h' }
  | { kind: 'daily'; open: string; close: string };

export interface Helpline {
  /** Stable id; also used in the hidden-predefined list. Never reuse. */
  id: string;
  name: LocalizedText;
  /** Number as dialled inside Bangladesh, for display. */
  phone: string;
  /** Value for tel: links (digits, optional leading +). */
  tel: string;
  category: HelplineCategory;
  /** What this line is for, in one plain sentence. */
  description: LocalizedText;
  hours: LocalizedText;
  /** Structured hours for the open/closed badge; absent = unknown. */
  structuredHours?: HelplineHours;
  /** Honest cost label; never claim "free" without a source. */
  cost: LocalizedText;
  sourceUrl: string;
  /** Who verified this entry (human review marker, not invented names). */
  verifiedBy: string;
  /** Human-readable name of the source listing, shown beside the number. */
  sourceName: LocalizedText;
  /** ISO date the number/hours/cost were last checked against sourceUrl. */
  verifiedOn: string;
  /** How this entry was verified. */
  verificationMethod: VerificationMethod;
  /** True when a human-approved directory override supplied phone/provenance (#394). */
  overrideApplied?: boolean;
}

/** Original full-pass date, kept for entries not rechecked on 2026-12-28. */
export const HELPLINES_VERIFIED_ON = '2026-12-26';
/** Recheck date for entries whose source was readable on 2026-12-28. */
const HELPLINES_REVERIFIED_ON = '2026-12-28';
const HELPLINES_VERIFIED_BY = 'maintainer-manual-check';

export const PREDEFINED_HELPLINES: readonly Helpline[] = [
  {
    // Bangladesh government emergency-call-centre listing: 999 is run
    // under Bangladesh Police for police/fire/ambulance, open 24
    // hours, toll-free. Page last updated 20 Jun 2026; rechecked
    // 2026-12-28.
    // https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b
    id: 'bd-999',
    name: {
      en: 'National Emergency Service 999',
      bn: 'জাতীয় জরুরি সেবা 999',
    },
    phone: '999',
    tel: '999',
    category: 'emergency',
    description: {
      en: 'Police, fire service and ambulance. Call first if life is in danger, you feel unsafe, or physical symptoms worry you.',
      bn: 'পুলিশ, ফায়ার সার্ভিস ও অ্যাম্বুলেন্স। জীবন ঝুঁকিতে থাকলে, অনিরাপদ বোধ করলে বা শারীরিক লক্ষণে দুশ্চিন্তা হলে প্রথমে এখানে কল করুন।',
    },
    hours: { en: '24 hours, every day', bn: 'প্রতিদিন ২৪ ঘণ্টা' },
    structuredHours: { kind: '24h' },
    cost: { en: 'Free (toll-free)', bn: 'ফ্রি (টোল-ফ্রি)' },
    sourceUrl:
      'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'Bangladesh government emergency-call-centre listing',
      bn: 'বাংলাদেশ সরকারের জরুরি কল সেন্টারের তালিকা',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    // Kaan Pete Roi, Bangladesh's emotional-support and suicide
    // prevention helpline: 09612-119911, daily 3pm–3am. It is NOT
    // open 24/7, and we do not claim the call is free — the 2024
    // Daily Star report states number and hours but not cost, so the
    // user's operator may charge its normal rate. Rechecked 2026-12-28.
    // https://www.thedailystar.net/life-living/news/suicide-prevention-helpline-kaan-pete-roi-10-years-and-counting-3612786
    id: 'kaan-pete-roi',
    name: { en: 'Kaan Pete Roi', bn: 'কান পেতে রই' },
    phone: '09612-119911',
    tel: '09612119911',
    category: 'emotional-support',
    description: {
      en: 'Emotional support and suicide-prevention helpline. Trained volunteers listen in confidence.',
      bn: 'মানসিক সাপোর্ট ও আত্মহত্যা প্রতিরোধের হেল্পলাইন। প্রশিক্ষিত স্বেচ্ছাসেবীরা গোপনীয়ভাবে শোনেন।',
    },
    hours: {
      en: 'Daily 3pm–3am (not 24 hours)',
      bn: 'প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়)',
    },
    structuredHours: { kind: 'daily', open: '15:00', close: '03:00' },
    cost: {
      en: 'Your operator may charge its normal call rate',
      bn: 'আপনার অপারেটর স্বাভাবিক কল রেট নিতে পারে',
    },
    sourceUrl:
      'https://www.thedailystar.net/life-living/news/suicide-prevention-helpline-kaan-pete-roi-10-years-and-counting-3612786',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'The Daily Star — Kaan Pete Roi helpline report',
      bn: 'দ্য ডেইলি স্টার — কান পেতে রই হেল্পলাইন প্রতিবেদন',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'published-report',
  },
  {
    // Moner Bondhu's own site describes 24/7 help through its
    // helpline and lists +880 1776632344. It calls counselling
    // "affordable" but publishes no fee, so the label asks people to
    // confirm cost first. Rechecked 2026-12-28.
    // https://monerbondhu.com/
    id: 'moner-bondhu',
    name: { en: 'Moner Bondhu', bn: 'মনের বন্ধু' },
    phone: '01776632344',
    tel: '+8801776632344',
    category: 'mental-health',
    description: {
      en: 'Mental-health counselling service (online and in person, Dhaka).',
      bn: 'মানসিক স্বাস্থ্য কাউন্সেলিং সেবা (অনলাইন ও সরাসরি, ঢাকা)।',
    },
    hours: {
      en: '24/7 hotline, per their website',
      bn: 'তাদের ওয়েবসাইট অনুযায়ী ২৪/৭ হটলাইন',
    },
    structuredHours: { kind: '24h' },
    cost: {
      en: 'Fees are not listed on their website — ask before booking; normal call charges may apply',
      bn: 'তাদের ওয়েবসাইটে ফি উল্লেখ নেই — বুক করার আগে জেনে নিন; স্বাভাবিক কল চার্জ প্রযোজ্য হতে পারে',
    },
    sourceUrl: 'https://monerbondhu.com/',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'Moner Bondhu official website',
      bn: 'মনের বন্ধুর অফিসিয়াল ওয়েবসাইট',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'official-website',
  },
  {
    // Shastho Batayon 16263 (DGHS): doctors by phone, including
    // mental-health advice. The official government listing rechecked
    // 2026-12-28 states a call rate of 2 taka 45 paisa per minute and
    // does not state hours, so we no longer claim 24 hours or free.
    // https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b
    id: 'shastho-batayon-16263',
    name: { en: 'Shastho Batayon 16263', bn: 'স্বাস্থ্য বাতায়ন 16263' },
    phone: '16263',
    tel: '16263',
    category: 'health-advice',
    description: {
      en: 'Government health line: talk to a doctor, including mental-health advice and hospital information.',
      bn: 'সরকারি স্বাস্থ্য লাইন: ডাক্তারের সঙ্গে কথা বলুন — মানসিক স্বাস্থ্যের পরামর্শ ও হাসপাতালের তথ্যসহ।',
    },
    hours: {
      en: 'Hours are not stated on the official listing — call to check',
      bn: 'সরকারি তালিকায় সময় উল্লেখ নেই — কল করে জেনে নিন',
    },
    cost: {
      en: '2.45 taka per minute, per the official government listing',
      bn: 'সরকারি তালিকা অনুযায়ী মিনিটে ২.৪৫ টাকা',
    },
    sourceUrl:
      'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'Bangladesh government emergency-call-centre listing',
      bn: 'বাংলাদেশ সরকারের জরুরি কল সেন্টারের তালিকা',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    // National Helpline Centre for Violence Against Women and
    // Children, Ministry of Women and Children Affairs: 109,
    // 24 hours, toll-free (government listing, rechecked 2026-12-28).
    // https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b
    id: 'women-children-109',
    name: {
      en: 'Violence against women & children 109',
      bn: 'নারী ও শিশু নির্যাতন প্রতিরোধ 109',
    },
    phone: '109',
    tel: '109',
    category: 'women-children',
    description: {
      en: 'For women and children facing violence, and for family or neighbours reporting it.',
      bn: 'নির্যাতনের শিকার নারী ও শিশুদের জন্য, এবং পরিবার বা প্রতিবেশীর জানানোর জন্য।',
    },
    hours: { en: '24 hours, every day', bn: 'প্রতিদিন ২৪ ঘণ্টা' },
    structuredHours: { kind: '24h' },
    cost: { en: 'Free (toll-free)', bn: 'ফ্রি (টোল-ফ্রি)' },
    sourceUrl:
      'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'Bangladesh government emergency-call-centre listing',
      bn: 'বাংলাদেশ সরকারের জরুরি কল সেন্টারের তালিকা',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    // Child Helpline 1098, Department of Social Services: 24-hour
    // emergency help for children at risk, toll-free (government
    // listing, rechecked 2026-12-28).
    // https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b
    id: 'child-helpline-1098',
    name: { en: 'Child Helpline 1098', bn: 'চাইল্ড হেল্পলাইন 1098' },
    phone: '1098',
    tel: '1098',
    category: 'children',
    description: {
      en: 'For children in danger or distress, and for anyone worried about a child.',
      bn: 'বিপদে বা কষ্টে থাকা শিশুদের জন্য, এবং কোনো শিশুকে নিয়ে দুশ্চিন্তায় থাকা যে কারো জন্য।',
    },
    hours: { en: '24 hours, every day', bn: 'প্রতিদিন ২৪ ঘণ্টা' },
    structuredHours: { kind: '24h' },
    cost: { en: 'Free (toll-free)', bn: 'ফ্রি (টোল-ফ্রি)' },
    sourceUrl:
      'https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'Bangladesh government emergency-call-centre listing',
      bn: 'বাংলাদেশ সরকারের জরুরি কল সেন্টারের তালিকা',
    },
    verifiedOn: HELPLINES_REVERIFIED_ON,
    verificationMethod: 'official-list',
  },
  {
    // National Institute of Mental Health (NIMH), Dhaka: the number
    // on its official site is labelled a feedback contact, NOT a
    // crisis helpline, and the site states no hours. Included only
    // as a hospital contact, labelled that way. The old NIMH COVID
    // hotlines (01404000080/81, 2020) are deliberately NOT listed.
    // nimh.gov.bd returned 522 / did not resolve on 2026-12-28, so
    // this keeps its 2026-12-26 verification and must be rechecked;
    // do not replace it from a mirror or listicle.
    // https://nimh.gov.bd/
    id: 'nimh-dhaka',
    name: {
      en: 'National Institute of Mental Health, Dhaka',
      bn: 'জাতীয় মানসিক স্বাস্থ্য ইনস্টিটিউট, ঢাকা',
    },
    phone: '01340-337733',
    tel: '+8801340337733',
    category: 'hospital',
    description: {
      en: 'Government mental-health hospital contact (Sher-e-Bangla Nagar, Dhaka). This is a hospital contact, not a crisis helpline.',
      bn: 'সরকারি মানসিক স্বাস্থ্য হাসপাতালের যোগাযোগ (শেরে বাংলা নগর, ঢাকা)। এটি হাসপাতালের নম্বর, সংকটকালীন হেল্পলাইন নয়।',
    },
    hours: {
      en: 'Hours not stated on their website',
      bn: 'তাদের ওয়েবসাইটে সময় উল্লেখ নেই',
    },
    cost: {
      en: 'Normal call charges may apply',
      bn: 'স্বাভাবিক কল চার্জ প্রযোজ্য হতে পারে',
    },
    sourceUrl: 'https://nimh.gov.bd/',
    verifiedBy: HELPLINES_VERIFIED_BY,
    sourceName: {
      en: 'National Institute of Mental Health official website',
      bn: 'জাতীয় মানসিক স্বাস্থ্য ইনস্টিটিউটের অফিসিয়াল ওয়েবসাইট',
    },
    verifiedOn: HELPLINES_VERIFIED_ON,
    verificationMethod: 'official-website',
  },
];

/**
 * Deliberately omitted on 2026-12-26, rechecked 2026-12-28 (do not add
 * without a readable source stating number + hours):
 * - "National Mental Health Helpline 16789" — only low-authority
 *   listicles, no official/primary source found.
 * - NIMH COVID-era hotlines 01404000080/81 — from 2020 reporting,
 *   no evidence they still run.
 * - Older Kaan Pete Roi mobile numbers — superseded by 09612-119911.
 * - NIMH's website was unreachable on 2026-12-28; the existing entry
 *   keeps its 2026-12-26 verification. Do not refresh it from a mirror,
 *   social post, or listicle, and recheck before its 90-day due date.
 */

/* ------------------------------------------------------------------ */
/* Safety rules                                                        */
/* ------------------------------------------------------------------ */

export interface SafetyRule {
  id: string;
  title: LocalizedText;
  body: LocalizedText;
}

/**
 * Short, plain safety rules shown beside the contacts. Wording is
 * careful not to diagnose, not to promise that panic is harmless,
 * and to put 999 / urgent care first whenever safety or physical
 * symptoms are in question.
 */
export const SAFETY_RULES: readonly SafetyRule[] = [
  {
    id: 'danger-first-999',
    title: {
      en: 'In danger, call 999 first',
      bn: 'বিপদে প্রথমে 999-এ কল করুন',
    },
    body: {
      en: 'If life is in danger, you might act on urges to harm yourself, or someone else is at risk, call 999 or go to the nearest hospital emergency department. Do not wait for a helpline to open.',
      bn: 'জীবন ঝুঁকিতে থাকলে, নিজের ক্ষতি করার তাগিদে কাজ করে ফেলতে পারেন মনে হলে, বা অন্য কেউ ঝুঁকিতে থাকলে 999-এ কল করুন বা কাছের হাসপাতালের জরুরি বিভাগে যান। কোনো হেল্পলাইন খোলার অপেক্ষা করবেন না।',
    },
  },
  {
    id: 'physical-symptoms',
    title: {
      en: 'Worrying physical symptoms need medical care',
      bn: 'দুশ্চিন্তাজনক শারীরিক লক্ষণে চিকিৎসা নিন',
    },
    body: {
      en: 'This app cannot tell whether symptoms need medical care. Chest pain, trouble breathing, fainting, or symptoms that feel different from your usual panic mean: call 999 or seek urgent care.',
      bn: 'লক্ষণ দেখে চিকিৎসা লাগবে কি না এই অ্যাপ বলতে পারে না। বুকে ব্যথা, শ্বাস নিতে কষ্ট, অজ্ঞান হয়ে যাওয়া, বা স্বাভাবিক প্যানিকের চেয়ে আলাদা লক্ষণ হলে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।',
    },
  },
  {
    id: 'do-not-stay-alone',
    title: {
      en: 'Do not stay alone with it',
      bn: 'একা একা সামলাতে যাবেন না',
    },
    body: {
      en: 'Tell a trusted person nearby, or call/message one of your own contacts below. If nobody answers, try the next person, then a helpline.',
      bn: 'কাছের বিশ্বস্ত কাউকে জানান, অথবা নিচে আপনার নিজের যোগাযোগের কাউকে কল/মেসেজ করুন। কেউ না ধরলে পরের জনকে, তারপর হেল্পলাইনে চেষ্টা করুন।',
    },
  },
  {
    id: 'closed-line-fallback',
    title: {
      en: 'If a line is closed or unanswered',
      bn: 'কোনো লাইন বন্ধ থাকলে বা না ধরলে',
    },
    body: {
      en: 'Some lines keep limited hours (Kaan Pete Roi: daily 3pm–3am). Outside those hours, or if a call does not connect, call 999, 16263, or a trusted person instead of waiting.',
      bn: 'কিছু লাইনের সময় সীমিত (কান পেতে রই: প্রতিদিন বিকেল ৩টা–রাত ৩টা)। সেই সময়ের বাইরে, বা কল না লাগলে, অপেক্ষা না করে 999, 16263 বা বিশ্বস্ত কাউকে কল করুন।',
    },
  },
  {
    id: 'make-safe-place',
    title: {
      en: 'Make the next few minutes safer',
      bn: 'পরের কয়েক মিনিট নিরাপদ করুন',
    },
    body: {
      en: 'Move away from anything you could use to harm yourself, sit down somewhere safe, and slow your breathing out. If driving, pull over safely first.',
      bn: 'নিজের ক্ষতি করতে ব্যবহার হতে পারে এমন জিনিস থেকে দূরে যান, নিরাপদ জায়গায় বসুন, শ্বাস ছাড়াটা ধীর করুন। গাড়ি চালালে আগে নিরাপদে থামুন।',
    },
  },
  {
    id: 'save-before-you-need',
    title: {
      en: 'Save your people before you need them',
      bn: 'প্রয়োজনের আগেই নিজের মানুষদের নম্বর রাখুন',
    },
    body: {
      en: 'Add 2–3 of your own contacts below while you feel calm, and keep this list where you can reach it in one tap.',
      bn: 'শান্ত থাকা অবস্থায় নিচে নিজের ২–৩ জন মানুষের নম্বর যোগ করুন, আর এই তালিকা এক ট্যাপে পাওয়ার মতো জায়গায় রাখুন।',
    },
  },
];
