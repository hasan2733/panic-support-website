/**
 * Day-wise counselling-style journey for the AI companion (Joya / Joy).
 *
 * Approved scope: a gentle Day 1–7 self-help journey, then an ongoing
 * Day 8+ loop that revisits the same seven themes at the user's own
 * pace. Each day has one check-in, one CBT-informed exercise and one
 * small homework task, in English and Bengali (formal আপনি form).
 *
 * Safety boundaries (non-negotiable):
 * - This is self-help practice, NOT counselling, diagnosis or
 *   treatment. Copy never labels the user, never interprets check-in
 *   scores, and never promises improvement. Scores are stored only so
 *   the user can see their own pattern; this module computes no
 *   severity, risk or alert from them.
 * - Crisis/medical handling stays with the existing fixed bypass in
 *   turnEngine. The journey must never be offered during crisis,
 *   medical or panic-guide states (see mayOfferDayJourney), and its
 *   copy deliberately contains no emergency number of its own — the
 *   companion screen already carries exactly one 999 + Kaan pill, and
 *   the journey must not add a second one.
 * - Day 4 "small step" work is limited to safe, ordinary situations.
 *   It is not exposure therapy and must never push the user into
 *   anything unsafe or overwhelming.
 *
 * Progress / privacy rules:
 * - Device-local only, mirroring companionChoice.ts: guest progress
 *   lives under the base key, a signed-in account under its own scoped
 *   key. Guest progress is NEVER adopted into an account on sign-in,
 *   and one account never sees another account's progress.
 * - Never synced to Firestore and never sent to any provider.
 * - Only completion, homework ticks, dates and optional 0–10 check-in
 *   ratings are stored. Free-text reflections are NOT persisted by
 *   this module; if the UI lets the user write, that text stays in
 *   the session unless a separately approved feature saves it.
 * - Registered in lib/dataStores.ts as a local-only, non-exportable
 *   store, so delete-all/logout clear it and backups never carry it.
 * - No streaks, no penalties: missing days never resets progress,
 *   and revisiting a completed day is always allowed.
 *
 * UI wiring note (CompanionPrototype.tsx is under active edit by
 * another stream, so this module is intentionally not imported there
 * yet): when wiring, keep it minimal —
 *   1. const [progress, setProgress] = useState(() =>
 *        readDayJourneyProgress());
 *      persist every change with writeDayJourneyProgress(next).
 *      Re-read when the active data scope changes (guest <-> account).
 *   2. Render from dayJourneyViewModel(progress, language, today):
 *      it already returns localised theme/check-in/exercise/homework,
 *      availability ('ready' | 'tomorrow' | 'revisit' | 'locked' |
 *      'paused') and the disclaimer. Show the disclaimer on the
 *      journey card, not buried in help.
 *   3. Gate the entry point with mayOfferDayJourney({ crisisActive,
 *      medicalActive, guideActive }) and unmount/hide the journey
 *      card whenever crisis/medical/guide becomes active.
 *   4. 'tomorrow' is a soft pace suggestion: show the copy plus a
 *      "continue anyway" action; never hard-lock the current day.
 *   5. Do not add another emergency button/number inside the journey
 *      UI — reuse the screen's existing single 999 + Kaan pill.
 */
import {
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from '../../lib/dataStores';
import type { CompanionLang } from './companionTypes';

export type JourneyLang = CompanionLang;

export interface BilingualText {
  en: string;
  bn: string;
}

export interface DayJourneyExercise {
  title: BilingualText;
  minutes: number;
  steps: BilingualText[];
}

export interface DayJourneyHomework {
  title: BilingualText;
  minutes: number;
  instruction: BilingualText;
}

export interface DayJourneyDay {
  /** 1–7 within one cycle. */
  day: number;
  id: string;
  theme: BilingualText;
  focus: BilingualText;
  checkInPrompt: BilingualText;
  exercise: DayJourneyExercise;
  homework: DayJourneyHomework;
  closing: BilingualText;
}

const t = (en: string, bn: string): BilingualText => ({ en, bn });

export const DAY_JOURNEY_DAYS: readonly DayJourneyDay[] = [
  {
    day: 1,
    id: 'noticing-your-pattern',
    theme: t('Noticing your pattern', 'আপনার ধাঁচটি লক্ষ করা'),
    focus: t(
      'See how a situation, your body, your thoughts and your actions connect — without judging yourself.',
      'পরিস্থিতি, আপনার শরীর, আপনার চিন্তা ও আপনার আচরণ কীভাবে একে অপরের সঙ্গে যুক্ত, তা নিজেকে বিচার না করে লক্ষ করুন।',
    ),
    checkInPrompt: t(
      'How has today felt so far, in your body and in your mind?',
      'আজ এখন পর্যন্ত আপনার শরীরে ও মনে কেমন লেগেছে?',
    ),
    exercise: {
      title: t('Map one moment', 'একটি মুহূর্তের ছবি আঁকুন'),
      minutes: 5,
      steps: [
        t(
          'Choose one recent moment when you felt a little uneasy — not the hardest one.',
          'সম্প্রতি আপনি একটু অস্বস্তি বোধ করেছেন, এমন একটি মুহূর্ত বেছে নিন — সবচেয়ে কঠিনটি নয়।',
        ),
        t(
          'Note four parts: the situation, what your body felt, the thought that came, and what you did next.',
          'চারটি অংশ লিখুন: পরিস্থিতি, আপনার শরীরে যা অনুভব করেছেন, যে চিন্তাটি এসেছিল, এবং এরপর আপনি যা করেছেন।',
        ),
        t(
          'Circle the one part you might gently influence next time. There is no wrong answer.',
          'পরের বার আপনি যেই অংশটিতে আলতোভাবে প্রভাব ফেলতে পারবেন, সেটিতে দাগ দিন। এখানে ভুল উত্তর বলে কিছু নেই।',
        ),
      ],
    },
    homework: {
      title: t('Notice, do not fix', 'লক্ষ করুন, ঠিক করতে যাবেন না'),
      minutes: 2,
      instruction: t(
        'Once today, when unease appears, quietly name the trigger and one body signal. You do not need to change anything.',
        'আজ একবার, অস্বস্তি এলে মনে মনে তার কারণ ও শরীরের একটি সংকেতের নাম বলুন। আপনার কিছুই বদলানোর দরকার নেই।',
      ),
    },
    closing: t(
      'Noticing is itself a skill, and you practised it today.',
      'লক্ষ করাটাই একটি দক্ষতা, আর আজ আপনি সেটিই অনুশীলন করেছেন।',
    ),
  },
  {
    day: 2,
    id: 'calming-your-body',
    theme: t('Calming your body', 'আপনার শরীরকে শান্ত করা'),
    focus: t(
      'Your body often reacts before your mind catches up. A slower out-breath can help your body settle.',
      'আপনার মন বুঝে ওঠার আগেই শরীর প্রায়ই প্রতিক্রিয়া দেখায়। ধীরে শ্বাস ছাড়লে আপনার শরীর শান্ত হতে সাহায্য পেতে পারে।',
    ),
    checkInPrompt: t(
      'How tense does your body feel right now, and how did you sleep?',
      'এই মুহূর্তে আপনার শরীর কতটা টানটান লাগছে, আর আপনার ঘুম কেমন হয়েছে?',
    ),
    exercise: {
      title: t(
        'Slow breathing, 4 in and 6 out',
        'ধীর শ্বাস: ৪ গুনে নিন, ৬ গুনে ছাড়ুন',
      ),
      minutes: 3,
      steps: [
        t(
          'Sit comfortably and let your shoulders drop. Breathe in gently for a count of 4.',
          'আরাম করে বসুন এবং কাঁধ দুটি ঢিলে করে দিন। ৪ গুনতে গুনতে আলতোভাবে শ্বাস নিন।',
        ),
        t(
          'Breathe out slowly for a count of 6, as if cooling a cup of tea.',
          'এক কাপ চা ঠান্ডা করার মতো করে ৬ গুনতে গুনতে ধীরে শ্বাস ছাড়ুন।',
        ),
        t(
          'Repeat for about two minutes. If you feel dizzy or uncomfortable, stop and breathe normally.',
          'প্রায় দুই মিনিট এভাবে চালিয়ে যান। মাথা ঘুরলে বা অস্বস্তি লাগলে থামুন এবং স্বাভাবিকভাবে শ্বাস নিন।',
        ),
      ],
    },
    homework: {
      title: t('Practise while calm', 'শান্ত থাকা অবস্থায় অনুশীলন করুন'),
      minutes: 2,
      instruction: t(
        'Practise the slow breathing twice today at calm moments, so it feels familiar when you need it.',
        'আজ শান্ত মুহূর্তে দুইবার ধীর শ্বাসের অনুশীলন করুন, যাতে প্রয়োজনের সময় এটি আপনার কাছে পরিচিত লাগে।',
      ),
    },
    closing: t(
      'You gave your body a slower rhythm to return to.',
      'আপনি আপনার শরীরকে ফিরে আসার মতো একটি ধীর ছন্দ দিয়েছেন।',
    ),
  },
  {
    day: 3,
    id: 'thoughts-are-not-facts',
    theme: t('Thoughts are not facts', 'চিন্তা মানেই সত্য নয়'),
    focus: t(
      'A worrying thought is one possible story, not a proven fact. You can check it gently.',
      'দুশ্চিন্তার একটি চিন্তা হলো সম্ভাব্য একটি গল্প মাত্র, প্রমাণিত সত্য নয়। আপনি আলতোভাবে তা যাচাই করতে পারেন।',
    ),
    checkInPrompt: t(
      'What has your mind been returning to today?',
      'আজ আপনার মন বারবার কোন বিষয়ে ফিরে যাচ্ছে?',
    ),
    exercise: {
      title: t('Catch, check, choose', 'ধরুন, যাচাই করুন, বেছে নিন'),
      minutes: 7,
      steps: [
        t(
          'Write down one worrying thought from today, in your own words.',
          'আজকের একটি দুশ্চিন্তার চিন্তা আপনার নিজের ভাষায় লিখুন।',
        ),
        t(
          'Check it: what supports this thought, what does not, and what would you say to a friend thinking this?',
          'যাচাই করুন: এই চিন্তার পক্ষে কী আছে, বিপক্ষে কী আছে, এবং আপনার বন্ধু এমন ভাবলে আপনি তাকে কী বলতেন?',
        ),
        t(
          'Choose a balanced version — kinder and more accurate, not forced-positive.',
          'একটি ভারসাম্যপূর্ণ রূপ বেছে নিন — আরও সদয় ও আরও সঠিক, জোর করে ইতিবাচক নয়।',
        ),
      ],
    },
    homework: {
      title: t('Name the thought', 'চিন্তাটির নাম বলুন'),
      minutes: 1,
      instruction: t(
        'Once today, when a hard thought comes, say quietly: "I notice I am having the thought that…" and let it pass by.',
        'আজ একবার, কঠিন কোনো চিন্তা এলে মনে মনে বলুন: “আমি লক্ষ করছি, আমার মনে এই চিন্তাটি আসছে যে…” এবং সেটিকে পাশ কাটিয়ে যেতে দিন।',
      ),
    },
    closing: t(
      'You do not have to believe every thought your mind offers you.',
      'আপনার মন যে প্রতিটি চিন্তা সামনে আনে, তার সবগুলো বিশ্বাস করা আপনার জন্য জরুরি নয়।',
    ),
  },
  {
    day: 4,
    id: 'one-small-step',
    theme: t('One small step', 'একটি ছোট পদক্ষেপ'),
    focus: t(
      'Avoiding things can shrink your world over time. One small, safe step can widen it again.',
      'বিষয় এড়িয়ে চললে সময়ের সঙ্গে আপনার জগৎ ছোট হয়ে আসতে পারে। একটি ছোট ও নিরাপদ পদক্ষেপ তা আবার বড় করতে পারে।',
    ),
    checkInPrompt: t(
      'Is there something ordinary you have been putting off because it feels uneasy?',
      'অস্বস্তি লাগে বলে আপনি কি সাধারণ কোনো কাজ ফেলে রাখছেন?',
    ),
    exercise: {
      title: t('Build a tiny ladder', 'একটি ছোট সিঁড়ি বানান'),
      minutes: 6,
      steps: [
        t(
          'Choose one safe, ordinary thing you have been avoiding. Skip anything unsafe.',
          'আপনি এড়িয়ে চলছেন এমন একটি নিরাপদ ও সাধারণ বিষয় বেছে নিন। অনিরাপদ কিছু বেছে নেবেন না।',
        ),
        t(
          'Break it into the smallest steps you can imagine, from easiest to hardest.',
          'সেটিকে আপনার কল্পনার সবচেয়ে ছোট ছোট ধাপে ভাগ করুন, সহজ থেকে কঠিন অনুযায়ী।',
        ),
        t(
          'Pick only the easiest step for today. The rest can wait.',
          'আজকের জন্য শুধু সবচেয়ে সহজ ধাপটি বেছে নিন। বাকিটা অপেক্ষা করতে পারে।',
        ),
      ],
    },
    homework: {
      title: t('Try the easiest step', 'সবচেয়ে সহজ ধাপটি চেষ্টা করুন'),
      minutes: 5,
      instruction: t(
        'Try that easiest step once. If it feels overwhelming, stop, ground yourself, and rest — trying already counts.',
        'সেই সবচেয়ে সহজ ধাপটি একবার চেষ্টা করুন। খুব বেশি মনে হলে থামুন, নিজেকে স্থির করুন এবং বিশ্রাম নিন — চেষ্টা করাটাই যথেষ্ট।',
      ),
    },
    closing: t(
      'Small steps, repeated kindly, are how confidence quietly grows.',
      'সদয়ভাবে বারবার নেওয়া ছোট পদক্ষেপেই আত্মবিশ্বাস নীরবে বাড়ে।',
    ),
  },
  {
    day: 5,
    id: 'rhythm-for-steadier-days',
    theme: t('A rhythm for steadier days', 'স্থির দিনের জন্য একটি ছন্দ'),
    focus: t(
      'Sleep, movement and small meaningful moments steady the ground your mind stands on.',
      'ঘুম, চলাফেরা ও ছোট অর্থপূর্ণ মুহূর্ত আপনার মনের দাঁড়ানোর জমিকে স্থির করে।',
    ),
    checkInPrompt: t(
      'How were your sleep, energy and mood over the last day?',
      'গত এক দিনে আপনার ঘুম, শক্তি ও মেজাজ কেমন ছিল?',
    ),
    exercise: {
      title: t('Plan two small anchors', 'দুটি ছোট নোঙর পরিকল্পনা করুন'),
      minutes: 5,
      steps: [
        t(
          'Choose one small pleasant activity and one small meaningful activity for today or tomorrow.',
          'আজ বা আগামীকালের জন্য একটি ছোট আনন্দের কাজ ও একটি ছোট অর্থপূর্ণ কাজ বেছে নিন।',
        ),
        t(
          'Give each a rough time, and make them small enough that a hard day cannot easily cancel them.',
          'প্রতিটির জন্য মোটামুটি একটি সময় ঠিক করুন, এবং সেগুলো এত ছোট রাখুন যাতে কঠিন দিনেও সহজে বাতিল না হয়।',
        ),
        t(
          'Choose a wake-up time you can keep most days, even after a poor night.',
          'বেশিরভাগ দিন ধরে রাখতে পারবেন এমন একটি ঘুম থেকে ওঠার সময় বেছে নিন, খারাপ রাতের পরেও।',
        ),
      ],
    },
    homework: {
      title: t('Do one anchor', 'একটি নোঙর সম্পন্ন করুন'),
      minutes: 10,
      instruction: t(
        'Do one of your two planned activities today, however briefly, and notice how it felt.',
        'আজ আপনার পরিকল্পিত দুটি কাজের একটি করুন, যত অল্প সময়ের জন্যই হোক, এবং কেমন লাগল তা লক্ষ করুন।',
      ),
    },
    closing: t(
      'A steadier rhythm is built from ordinary days, not perfect ones.',
      'স্থির ছন্দ গড়ে ওঠে সাধারণ দিন দিয়ে, নিখুঁত দিন দিয়ে নয়।',
    ),
  },
  {
    day: 6,
    id: 'sorting-worries',
    theme: t('Sorting your worries', 'আপনার দুশ্চিন্তাগুলো গুছিয়ে দেখা'),
    focus: t(
      'Worries feel smaller when you sort what you can influence from what you cannot control.',
      'আপনি যা প্রভাবিত করতে পারেন আর যা আপনার নিয়ন্ত্রণে নেই — এই দুটি আলাদা করলে দুশ্চিন্তা ছোট মনে হয়।',
    ),
    checkInPrompt: t(
      'Which worry has been loudest for you today?',
      'আজ কোন দুশ্চিন্তাটি আপনার কাছে সবচেয়ে জোরালো ছিল?',
    ),
    exercise: {
      title: t('Sort, then one next step', 'গুছান, তারপর একটি পরের ধাপ'),
      minutes: 7,
      steps: [
        t(
          'List your current worries briefly, without solving any of them yet.',
          'আপনার বর্তমান দুশ্চিন্তাগুলো সংক্ষেপে লিখুন, এখনই কোনোটির সমাধান না করে।',
        ),
        t(
          'Sort each one: "I can influence this" or "this is outside my control".',
          'প্রতিটিকে গুছান: “এটি আমি প্রভাবিত করতে পারি” অথবা “এটি আমার নিয়ন্ত্রণের বাইরে”।',
        ),
        t(
          'For one worry you can influence, write a single next step small enough for today.',
          'আপনি প্রভাবিত করতে পারেন এমন একটি দুশ্চিন্তার জন্য, আজকের উপযোগী একটি মাত্র পরের ধাপ লিখুন।',
        ),
      ],
    },
    homework: {
      title: t('A set worry time', 'দুশ্চিন্তার জন্য নির্দিষ্ট সময়'),
      minutes: 10,
      instruction: t(
        'Give worries one set ten minutes today. Outside that time, note the worry and gently postpone it.',
        'আজ দুশ্চিন্তাকে নির্দিষ্ট দশ মিনিট সময় দিন। সেই সময়ের বাইরে দুশ্চিন্তাটি লিখে রেখে আলতোভাবে পিছিয়ে দিন।',
      ),
    },
    closing: t(
      'You cannot control everything, and you do not have to carry it all at once.',
      'সবকিছু আপনার নিয়ন্ত্রণে নেই, এবং সবকিছু একসঙ্গে বহন করাও আপনার দরকার নেই।',
    ),
  },
  {
    day: 7,
    id: 'your-calm-plan',
    theme: t('Your calm plan', 'আপনার শান্ত থাকার পরিকল্পনা'),
    focus: t(
      'Gather what helped this week into a simple plan you can reach for on a hard day.',
      'এই সপ্তাহে যা সাহায্য করেছে, তা একটি সহজ পরিকল্পনায় গুছিয়ে রাখুন, যাতে কঠিন দিনে আপনি তা হাতের কাছে পান।',
    ),
    checkInPrompt: t(
      'Looking back over this week, what helped you even a little?',
      'এই সপ্তাহের দিকে ফিরে তাকালে, কোন বিষয়টি আপনাকে সামান্য হলেও সাহায্য করেছে?',
    ),
    exercise: {
      title: t('Write your calm plan', 'আপনার শান্ত থাকার পরিকল্পনা লিখুন'),
      minutes: 8,
      steps: [
        t(
          'Note your early signs that a hard moment is building, and three tools from this week that helped you.',
          'কঠিন মুহূর্ত গড়ে ওঠার আপনার প্রাথমিক সংকেতগুলো এবং এই সপ্তাহের যে তিনটি উপায় আপনাকে সাহায্য করেছে, তা লিখুন।',
        ),
        t(
          'Name one trusted person and one professional or support service you could reach out to.',
          'একজন বিশ্বস্ত মানুষ এবং একজন পেশাদার বা সহায়তা সেবার নাম লিখুন, যাদের কাছে আপনি পৌঁছাতে পারবেন।',
        ),
        t(
          'Write what you will do first on a hard day. If you ever feel unsafe, use the emergency help in this app right away.',
          'কঠিন দিনে আপনি প্রথমে কী করবেন, তা লিখুন। কখনো নিজেকে অনিরাপদ মনে হলে, এই অ্যাপের জরুরি সহায়তা সঙ্গে সঙ্গে ব্যবহার করুন।',
        ),
      ],
    },
    homework: {
      title: t('Keep the plan close', 'পরিকল্পনাটি কাছে রাখুন'),
      minutes: 2,
      instruction: t(
        'Keep your calm plan where you can find it, and choose which day you would like to revisit next week.',
        'আপনার শান্ত থাকার পরিকল্পনাটি এমন জায়গায় রাখুন যেখানে আপনি তা খুঁজে পাবেন, এবং আগামী সপ্তাহে কোন দিনটি আবার দেখতে চান তা বেছে নিন।',
      ),
    },
    closing: t(
      'You have a plan now, and you can return to any day whenever you wish.',
      'এখন আপনার একটি পরিকল্পনা আছে, এবং আপনি চাইলে যেকোনো দিনে ফিরে আসতে পারেন।',
    ),
  },
] as const;

export const DAY_JOURNEY_COPY = {
  title: t('A gentle 7-day journey', 'সাত দিনের একটি কোমল যাত্রা'),
  subtitle: t(
    'One theme a day: a short check-in, one exercise, one small homework task. Miss a day? Simply continue where you left off.',
    'প্রতিদিন একটি বিষয়: একটি সংক্ষিপ্ত খোঁজখবর, একটি অনুশীলন, একটি ছোট বাড়ির কাজ। একদিন বাদ গেলে? আপনি যেখানে থেমেছিলেন, সেখান থেকেই এগিয়ে যান।',
  ),
  disclaimer: t(
    'This journey is self-help practice with an AI companion. It is not counselling, and it cannot diagnose or treat any condition. It does not replace a qualified professional — if you need support, please reach out to one.',
    'এই যাত্রা একটি এআই সঙ্গীর সঙ্গে আত্ম-সহায়তার অনুশীলন। এটি কাউন্সেলিং নয়, এবং এটি কোনো অবস্থা নির্ণয় বা চিকিৎসা করতে পারে না। এটি যোগ্য পেশাদারের বিকল্প নয় — সহায়তা প্রয়োজন হলে আপনি অনুগ্রহ করে একজন যোগ্য পেশাদারের কাছে পৌঁছান।',
  ),
  ongoingNote: t(
    'After Day 7, the journey continues by revisiting these themes at your own pace. There is no finish line to fall behind.',
    '৭ম দিনের পর, এই বিষয়গুলো আপনার নিজের গতিতে আবার দেখে যাত্রা চলতে থাকে। পিছিয়ে পড়ার মতো কোনো শেষ সীমা নেই।',
  ),
  checkIn: t('Check-in', 'খোঁজখবর'),
  checkInNote: t(
    'Optional, and only for your own reflection. Your answers are kept on this device and are never used to label or judge you. Journey progress is not synced and is not included in backups; signing out or deleting your data removes it from this device. You can delete it any time below.',
    'ঐচ্ছিক, এবং শুধু আপনার নিজের ভাবনার জন্য। আপনার উত্তর এই ডিভাইসেই থাকে এবং কখনো আপনাকে চিহ্নিত বা বিচার করতে ব্যবহার করা হয় না। যাত্রার অগ্রগতি সিঙ্ক হয় না এবং ব্যাকআপেও থাকে না; সাইন আউট করলে বা তথ্য মুছে ফেললে এটি এই ডিভাইস থেকে মুছে যাবে। নিচে থেকে যেকোনো সময় আপনি এটি মুছে ফেলতে পারবেন।',
  ),
  mood: t('Mood', 'মেজাজ'),
  moodLow: t('very low', 'খুব খারাপ'),
  moodHigh: t('very good', 'খুব ভালো'),
  tension: t('Tension', 'টান'),
  tensionLow: t('calm', 'শান্ত'),
  tensionHigh: t('very tense', 'খুব টানটান'),
  sleep: t('Sleep', 'ঘুম'),
  sleepLow: t('very poor', 'খুব খারাপ'),
  sleepHigh: t('well rested', 'ভালো বিশ্রাম হয়েছে'),
  exercise: t('Today’s exercise', 'আজকের অনুশীলন'),
  homework: t('Homework', 'বাড়ির কাজ'),
  homeworkDone: t('I did this', 'আমি এটি করেছি'),
  completeDay: t('Complete today', 'আজকের দিন সম্পন্ন করুন'),
  revisit: t('Revisit', 'আবার দেখুন'),
  tomorrow: t(
    'You completed a day today. Resting until tomorrow is part of the journey.',
    'আপনি আজ একটি দিন সম্পন্ন করেছেন। আগামীকাল পর্যন্ত বিশ্রাম নেওয়াও যাত্রার অংশ।',
  ),
  continueAnyway: t('Continue anyway', 'তবুও এগিয়ে যান'),
  locked: t(
    'This day opens after you complete the day before it.',
    'আগের দিনটি সম্পন্ন করার পর এই দিনটি খুলবে।',
  ),
  pause: t('Pause journey', 'যাত্রা বিরতি দিন'),
  paused: t(
    'Your journey is paused. Your progress is saved on this device whenever you return.',
    'আপনার যাত্রা বিরতিতে আছে। আপনি যখনই ফিরবেন, আপনার অগ্রগতি এই ডিভাইসে সংরক্ষিত থাকবে।',
  ),
  resume: t('Resume journey', 'যাত্রা আবার শুরু করুন'),
  restart: t('Start again from Day 1', '১ম দিন থেকে আবার শুরু করুন'),
  minutes: t('minutes', 'মিনিট'),
} as const;

/** Content for any day number; Day 8+ revisits the 7 themes in order. */
export function journeyDayFor(dayNumber: number): {
  /** The user's overall day count (1, 2, 3, … with no upper limit). */
  day: number;
  /** Position inside the 7-day cycle (1–7). */
  cycleDay: number;
  isOngoing: boolean;
  content: DayJourneyDay;
} {
  const day = Math.max(1, Math.floor(dayNumber) || 1);
  const cycleDay = ((day - 1) % DAY_JOURNEY_DAYS.length) + 1;
  return {
    day,
    cycleDay,
    isOngoing: day > DAY_JOURNEY_DAYS.length,
    content: DAY_JOURNEY_DAYS[cycleDay - 1],
  };
}

/* ------------------------------------------------------------------ */
/* Progress (device-local, scope-separated, no free text)              */
/* ------------------------------------------------------------------ */

export interface DayCheckIn {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Optional 0–10 self-reflection ratings; never interpreted. */
  mood?: number;
  tension?: number;
  sleep?: number;
}

export interface DayJourneyProgress {
  version: 1;
  startedOn: string | null;
  /** Next uncompleted day; derived from completedDays. */
  currentDay: number;
  completedDays: number[];
  checkIns: Record<string, DayCheckIn>;
  homeworkDone: Record<string, boolean>;
  lastCompletedOn: string | null;
  paused: boolean;
}

export const emptyDayJourneyProgress = (): DayJourneyProgress => ({
  version: 1,
  startedOn: null,
  currentDay: 1,
  completedDays: [],
  checkIns: {},
  homeworkDone: {},
  lastCompletedOn: null,
  paused: false,
});

/** Local calendar date key (not UTC: "today" is the user's today). */
export function localDateKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAY = 3660;

const isValidDay = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= MAX_DAY;

const validRating = (value: unknown): number | undefined =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= 10
    ? Math.round(value)
    : undefined;

const deriveCurrentDay = (completedDays: number[]): number => {
  const done = new Set(completedDays);
  let day = 1;
  while (done.has(day)) day += 1;
  return day;
};

/** Sanitise anything found in storage; corrupt data becomes empty. */
export function parseDayJourneyProgress(raw: unknown): DayJourneyProgress {
  if (!raw || typeof raw !== 'object') return emptyDayJourneyProgress();
  const value = raw as Partial<DayJourneyProgress>;
  const completedDays = Array.isArray(value.completedDays)
    ? [...new Set(value.completedDays.filter(isValidDay))].sort((a, b) => a - b)
    : [];
  const checkIns: Record<string, DayCheckIn> = {};
  if (value.checkIns && typeof value.checkIns === 'object') {
    for (const [key, entry] of Object.entries(value.checkIns)) {
      const day = Number(key);
      if (!isValidDay(day) || !entry || typeof entry !== 'object') continue;
      const { date, mood, tension, sleep } = entry as DayCheckIn;
      if (typeof date !== 'string' || !DATE_KEY_RE.test(date)) continue;
      const clean: DayCheckIn = { date };
      const m = validRating(mood);
      const tn = validRating(tension);
      const s = validRating(sleep);
      if (m !== undefined) clean.mood = m;
      if (tn !== undefined) clean.tension = tn;
      if (s !== undefined) clean.sleep = s;
      checkIns[String(day)] = clean;
    }
  }
  const homeworkDone: Record<string, boolean> = {};
  if (value.homeworkDone && typeof value.homeworkDone === 'object') {
    for (const [key, entry] of Object.entries(value.homeworkDone)) {
      const day = Number(key);
      if (isValidDay(day) && entry === true) homeworkDone[String(day)] = true;
    }
  }
  return {
    version: 1,
    startedOn:
      typeof value.startedOn === 'string' && DATE_KEY_RE.test(value.startedOn)
        ? value.startedOn
        : null,
    currentDay: deriveCurrentDay(completedDays),
    completedDays,
    checkIns,
    homeworkDone,
    lastCompletedOn:
      typeof value.lastCompletedOn === 'string' &&
      DATE_KEY_RE.test(value.lastCompletedOn)
        ? value.lastCompletedOn
        : null,
    paused: value.paused === true,
  };
}

export const DAY_JOURNEY_STORAGE_KEY = 'psw_companion_day_journey_v1';

export const dayJourneyStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => scopedKey(DAY_JOURNEY_STORAGE_KEY, scope);

/**
 * Read progress for one scope only. Guest progress is never adopted
 * into a signed-in account, and accounts never share progress.
 */
export function readDayJourneyProgress(
  scope: DataScope = getActiveDataScope(),
): DayJourneyProgress {
  try {
    const raw = localStorage.getItem(dayJourneyStorageKey(scope));
    return raw
      ? parseDayJourneyProgress(JSON.parse(raw))
      : emptyDayJourneyProgress();
  } catch {
    return emptyDayJourneyProgress();
  }
}

export function writeDayJourneyProgress(
  progress: DayJourneyProgress,
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.setItem(
      dayJourneyStorageKey(scope),
      JSON.stringify(parseDayJourneyProgress(progress)),
    );
  } catch {
    // Storage unavailable (private mode): progress lasts this session.
  }
}

/** Clear only this scope's progress (explicit restart / user action). */
export function clearDayJourneyProgress(
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.removeItem(dayJourneyStorageKey(scope));
  } catch {
    // Storage unavailable: nothing stored.
  }
}

/* ------------------------------------------------------------------ */
/* Journey state transitions (pure; UI persists the result)            */
/* ------------------------------------------------------------------ */

export type DayAvailability =
  'ready' | 'tomorrow' | 'revisit' | 'locked' | 'paused';

/**
 * 'tomorrow' is a soft pacing suggestion after completing a day
 * today — the UI offers "continue anyway", it never hard-locks.
 * Missed days change nothing: there is no streak to lose.
 */
export function dayAvailability(
  progress: DayJourneyProgress,
  day: number,
  today: string = localDateKey(),
): DayAvailability {
  if (!isValidDay(day) || day > progress.currentDay) return 'locked';
  if (day < progress.currentDay) return 'revisit';
  if (progress.paused) return 'paused';
  if (progress.lastCompletedOn === today) return 'tomorrow';
  return 'ready';
}

const withStarted = (
  progress: DayJourneyProgress,
  today: string,
): DayJourneyProgress =>
  progress.startedOn ? progress : { ...progress, startedOn: today };

export function startDayJourney(
  progress: DayJourneyProgress,
  today: string = localDateKey(),
): DayJourneyProgress {
  return { ...withStarted(progress, today), paused: false };
}

export function pauseDayJourney(
  progress: DayJourneyProgress,
): DayJourneyProgress {
  return { ...progress, paused: true };
}

export function resumeDayJourney(
  progress: DayJourneyProgress,
): DayJourneyProgress {
  return { ...progress, paused: false };
}

/**
 * Record optional check-in ratings for the current or a completed
 * day. Future days are ignored. Ratings are clamped to 0–10 and are
 * never interpreted by this module.
 */
export function recordDayCheckIn(
  progress: DayJourneyProgress,
  day: number,
  ratings: { mood?: number; tension?: number; sleep?: number },
  today: string = localDateKey(),
): DayJourneyProgress {
  if (!isValidDay(day) || day > progress.currentDay) return progress;
  const entry: DayCheckIn = { date: today };
  const mood = validRating(
    ratings.mood === undefined
      ? undefined
      : Math.min(10, Math.max(0, ratings.mood)),
  );
  const tension = validRating(
    ratings.tension === undefined
      ? undefined
      : Math.min(10, Math.max(0, ratings.tension)),
  );
  const sleep = validRating(
    ratings.sleep === undefined
      ? undefined
      : Math.min(10, Math.max(0, ratings.sleep)),
  );
  if (mood !== undefined) entry.mood = mood;
  if (tension !== undefined) entry.tension = tension;
  if (sleep !== undefined) entry.sleep = sleep;
  return {
    ...withStarted(progress, today),
    checkIns: { ...progress.checkIns, [String(day)]: entry },
  };
}

/** Tick/untick homework for the current or a completed day only. */
export function setDayHomeworkDone(
  progress: DayJourneyProgress,
  day: number,
  done: boolean,
  today: string = localDateKey(),
): DayJourneyProgress {
  if (!isValidDay(day) || day > progress.currentDay) return progress;
  const homeworkDone = { ...progress.homeworkDone };
  if (done) homeworkDone[String(day)] = true;
  else delete homeworkDone[String(day)];
  return { ...withStarted(progress, today), homeworkDone };
}

/**
 * Complete the current day and advance. Completing an already
 * completed (revisited) or future day is a no-op, so progress can
 * never skip ahead or double-count. Check-in/homework are optional:
 * a day can be completed without them.
 */
export function completeJourneyDay(
  progress: DayJourneyProgress,
  day: number,
  today: string = localDateKey(),
): DayJourneyProgress {
  if (!isValidDay(day) || day !== progress.currentDay) return progress;
  const completedDays = [...progress.completedDays, day].sort((a, b) => a - b);
  return {
    ...withStarted(progress, today),
    completedDays,
    currentDay: deriveCurrentDay(completedDays),
    lastCompletedOn: today,
    paused: false,
  };
}

/**
 * The journey is a calm-day feature only. Never offer it during
 * crisis, medical or panic-guide states; those fixed flows own the
 * screen (and the single emergency pill) until they finish.
 */
export function mayOfferDayJourney(ctx: {
  crisisActive: boolean;
  medicalActive: boolean;
  guideActive: boolean;
}): boolean {
  return !ctx.crisisActive && !ctx.medicalActive && !ctx.guideActive;
}

/**
 * Privacy-safe subset the chat engine may see (reply/CBT audit §6):
 * day/theme/exercise ids and done-flags ONLY. Check-in scores, dates
 * and any free text never leave this module, so the companion can
 * reference today's theme and review homework without duplicating
 * the journey check-in or personalising from private ratings.
 * Returns null until the journey is started; a paused journey is
 * reported as paused so chat never pushes it. The caller (UI) passes
 * this explicitly — progress is never auto-read by the turn engine.
 */
export interface DayJourneyChatContext {
  day: number;
  cycleDay: number;
  themeId: string;
  exerciseTitle: string;
  checkInDone: boolean;
  homeworkDone: boolean;
  paused: boolean;
}

export function dayJourneyChatContext(
  progress: DayJourneyProgress,
): DayJourneyChatContext | null {
  if (!progress.startedOn) return null;
  const { day, cycleDay, content } = journeyDayFor(progress.currentDay);
  return {
    day,
    cycleDay,
    themeId: content.id,
    exerciseTitle: content.exercise.title.en,
    checkInDone: Boolean(progress.checkIns[String(day)]),
    homeworkDone: progress.homeworkDone[String(day)] === true,
    paused: progress.paused,
  };
}

/* ------------------------------------------------------------------ */
/* Localised view model for the (future) minimal UI wiring             */
/* ------------------------------------------------------------------ */

export interface DayJourneyViewModel {
  lang: JourneyLang;
  day: number;
  cycleDay: number;
  isOngoing: boolean;
  /** e.g. "Day 3 of 7" / ongoing "Day 9 · revisiting Day 2". */
  dayLabel: string;
  availability: DayAvailability;
  completedCount: number;
  paused: boolean;
  title: string;
  subtitle: string;
  disclaimer: string;
  ongoingNote: string;
  theme: string;
  focus: string;
  checkInPrompt: string;
  exercise: { title: string; minutes: number; steps: string[] };
  homework: {
    title: string;
    minutes: number;
    instruction: string;
    done: boolean;
  };
  closing: string;
  checkIn: DayCheckIn | null;
}

export function dayJourneyViewModel(
  progress: DayJourneyProgress,
  lang: JourneyLang,
  today: string = localDateKey(),
  viewingDay: number = progress.currentDay,
): DayJourneyViewModel {
  const { day, cycleDay, isOngoing, content } = journeyDayFor(viewingDay);
  const pick = (text: BilingualText) => text[lang];
  const bnDigits = (n: number) =>
    String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
  const dayLabel = isOngoing
    ? lang === 'bn'
      ? `দিন ${bnDigits(day)} · দিন ${bnDigits(cycleDay)}-এর বিষয় আবার`
      : `Day ${day} · revisiting Day ${cycleDay}`
    : lang === 'bn'
      ? `দিন ${bnDigits(day)} / ৭`
      : `Day ${day} of 7`;
  return {
    lang,
    day,
    cycleDay,
    isOngoing,
    dayLabel,
    availability: dayAvailability(progress, day, today),
    completedCount: progress.completedDays.length,
    paused: progress.paused,
    title: pick(DAY_JOURNEY_COPY.title),
    subtitle: pick(DAY_JOURNEY_COPY.subtitle),
    disclaimer: pick(DAY_JOURNEY_COPY.disclaimer),
    ongoingNote: pick(DAY_JOURNEY_COPY.ongoingNote),
    theme: pick(content.theme),
    focus: pick(content.focus),
    checkInPrompt: pick(content.checkInPrompt),
    exercise: {
      title: pick(content.exercise.title),
      minutes: content.exercise.minutes,
      steps: content.exercise.steps.map(pick),
    },
    homework: {
      title: pick(content.homework.title),
      minutes: content.homework.minutes,
      instruction: pick(content.homework.instruction),
      done: progress.homeworkDone[String(day)] === true,
    },
    closing: pick(content.closing),
    checkIn: progress.checkIns[String(day)] ?? null,
  };
}
