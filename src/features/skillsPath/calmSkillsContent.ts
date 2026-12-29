/**
 * Calm Skills Path — 14-day guided CBT-style self-help journey.
 *
 * Non-clinical psychoeducation and skill practice only. Not diagnosis,
 * therapy, treatment, or medication advice. Interoceptive awareness (Day 7)
 * is strictly gentle education — never unguided exposure exercises.
 * Every Bangla string uses the formal register (আপনি), never তুমি.
 */

export type SkillCategory =
  | 'psychoeducation'
  | 'breathing'
  | 'grounding'
  | 'body'
  | 'cbt'
  | 'sleep'
  | 'self-care'
  | 'planning';

export type PracticeTarget =
  | { kind: 'practice-technique'; techniqueId: string; searchHint: string }
  | { kind: 'practice-meditation'; meditationId: string; searchHint: string }
  | { kind: 'practice-games' }
  | { kind: 'tab'; tab: 'journal' | 'learn' }
  | { kind: 'more'; view: 'calm-plan' | 'routine' };

export interface BilingualText {
  en: string;
  bn: string;
}

export interface SkillDay {
  day: number;
  id: string;
  category: SkillCategory;
  readMinutes: 2 | 3;
  title: BilingualText;
  tagline: BilingualText;
  paragraphs: { en: string[]; bn: string[] };
  keyTakeaway: BilingualText;
  safetyNote?: BilingualText;
  practice: {
    label: BilingualText;
    instruction: BilingualText;
    target: PracticeTarget;
  };
  reflectionPrompt: BilingualText;
  reflectionPlaceholder: BilingualText;
}

export const SKILL_CATEGORY_LABELS: Record<SkillCategory, BilingualText> = {
  psychoeducation: { en: 'Understanding panic', bn: 'প্যানিক বোঝা' },
  breathing: { en: 'Breathing', bn: 'শ্বাস-প্রশ্বাস' },
  grounding: { en: 'Grounding', bn: 'গ্রাউন্ডিং' },
  body: { en: 'Body calm', bn: 'শরীরের শান্তি' },
  cbt: { en: 'CBT skills', bn: 'CBT দক্ষতা' },
  sleep: { en: 'Sleep wind-down', bn: 'ঘুমের প্রস্তুতি' },
  'self-care': { en: 'Self-compassion', bn: 'নিজের প্রতি মমতা' },
  planning: { en: 'Your plan', bn: 'আপনার পরিকল্পনা' },
};

export const CALM_SKILLS_DAYS: readonly SkillDay[] = [
  {
    day: 1,
    id: 'day-01-alarm-response',
    category: 'psychoeducation',
    readMinutes: 2,
    title: {
      en: 'Understanding the body’s alarm system',
      bn: 'শরীরের সতর্কতা সংকেত বোঝা',
    },
    tagline: {
      en: 'Why panic surges can feel sudden and intense — and how the panic cycle works.',
      bn: 'কেন প্যানিকের ঢেউ হঠাৎ ও তীব্র লাগতে পারে এবং প্যানিক চক্র কীভাবে কাজ করে।',
    },
    paragraphs: {
      en: [
        'Your nervous system carries an ancient alarm system meant to protect you during real danger. When it fires unexpectedly, adrenaline moves quickly through the body — heart rate rises, breathing speeds up, muscles tighten, and attention narrows.',
        'A panic cycle often grows when a sudden body sensation triggers a frightening interpretation (“something terrible is happening”), which signals the alarm system to push even harder. Knowing this pattern does not magically switch off fear, yet understanding it can make the wave feel slightly less mysterious.',
        'This 14-day path shares gentle self-help skills — not diagnosis or treatment. You move at your own pace. Skipping a day never resets anything, and you can revisit any finished day whenever you want.',
      ],
      bn: [
        'আপনার স্নায়ুতন্ত্রে একটি প্রাচীন সতর্কতা ব্যবস্থা আছে, যা প্রকৃত বিপদের সময় আপনাকে সুরক্ষা দেওয়ার জন্য তৈরি। এটি হঠাৎ সক্রিয় হলে শরীরে অ্যাড্রেনালিন দ্রুত কাজ করে — হৃদস্পন্দন বাড়ে, শ্বাস দ্রুত হয়, পেশি টানটান হয় এবং মনোযোগ সংকুচিত হয়ে যায়।',
        'হঠাৎ কোনো শারীরিক অনুভূতি থেকে ভয়ের ব্যাখ্যা তৈরি হলে (“ভয়াবহ কিছু ঘটতে যাচ্ছে”) সতর্কতা ব্যবস্থা আরও তীব্র হয় — এভাবেই প্যানিক চক্র গড়ে ওঠে। এই ধাঁচটি জানা মানেই ভয় সাথে সাথে চলে যাওয়া নয়, তবে এটি বোঝা গেলে ঢেউটি কিছুটা কম অজানা মনে হতে পারে।',
        'এই ১৪ দিনের পথটি কেবল সহায়ক স্ব-সহায়তা দক্ষতা শেখায় — এটি রোগ নির্ণয় বা চিকিৎসা নয়। আপনি নিজের গতিতে এগিয়ে যাবেন। কোনো দিন বাদ পড়লেও কিছু রিসেট হবে না, আর শেষ করা যেকোনো দিন আপনি আবার দেখতে পারবেন।',
      ],
    },
    keyTakeaway: {
      en: 'Panic symptoms often reflect a misfiring alarm loop — intense and exhausting, yet worth observing without adding extra blame.',
      bn: 'প্যানিকের লক্ষণ অনেক সময় অপ্রয়োজনীয় সতর্কতা সংকেতের ফল — এটি তীব্র ও ক্লান্তিকর, তবে নিজেকে দোষ না দিয়ে শান্তভাবে লক্ষ করা যায়।',
    },
    safetyNote: {
      en: 'Always treat new, severe, chest-related, or unusual physical symptoms seriously — seek urgent medical care or call 999 first rather than assuming they are panic.',
      bn: 'নতুন, তীব্র, বুক-সম্পর্কিত বা অস্বাভাবিক শারীরিক লক্ষণকে কখনোই হালকাভাবে নেবেন না — এগুলোকে প্যানিক ধরে না নিয়ে প্রথমে জরুরি চিকিৎসা নিন অথবা 999-এ কল করুন।',
    },
    practice: {
      label: {
        en: 'Explore the Learning Library',
        bn: 'শেখার লাইব্রেরি দেখুন',
      },
      instruction: {
        en: 'Open one short summary on how anxiety and panic work, and read just the key points.',
        bn: 'উদ্বেগ ও প্যানিক কীভাবে কাজ করে তার একটি ছোট সংক্ষেপ খুলুন এবং কেবল মূল পয়েন্টগুলো পড়ুন।',
      },
      target: { kind: 'tab', tab: 'learn' },
    },
    reflectionPrompt: {
      en: 'What is one sentence from today that felt slightly reassuring or familiar?',
      bn: 'আজকের কোন একটি লাইন আপনার কাছে কিছুটা পরিচিত বা স্বস্তিদায়ক মনে হয়েছে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: write a short line…',
      bn: 'ঐচ্ছিক: একটি ছোট লাইন লিখুন…',
    },
  },
  {
    day: 2,
    id: 'day-02-breathing-retraining',
    category: 'breathing',
    readMinutes: 2,
    title: {
      en: 'Gentle slower exhale breathing',
      bn: 'ধীর ও সহজ শ্বাস ছাড়ার অনুশীলন',
    },
    tagline: {
      en: 'Inviting a slightly longer out-breath without forcing or holding your breath.',
      bn: 'জোর না করে বা শ্বাস আটকে না রেখে ধীরে একটু লম্বা করে শ্বাস ছাড়া।',
    },
    paragraphs: {
      en: [
        'During anxious waves, breathing often shifts higher and faster in the chest. Trying to force huge deep breaths can sometimes feel uncomfortable or lightheaded.',
        'Instead, practice a soft, unforced rhythm: breathe in comfortably through your nose for about 4 counts, and let the air drift out gently for about 6 counts. There is no breath-holding required.',
        'Stop immediately if breathing focus feels dizzy, uncomfortable, or makes tension rise. Paced breathing is one tool among many — never a requirement, and grounding or movement may suit you better on some days.',
      ],
      bn: [
        'উদ্বেগের ঢেউয়ের সময় শ্বাস অনেক সময় বুকের উপরের অংশে দ্রুত ও অগভীর হয়ে যায়। জোর করে খুব বড় শ্বাস নেওয়ার চেষ্টা করলে কখনো কখনো অস্বস্তি বা মাথা হালকা লাগতে পারে।',
        'তার বদলে সহজ ও স্বাভাবিক ছন্দে চেষ্টা করুন: নাক দিয়ে আরাম করে প্রায় ৪ গোনা পর্যন্ত শ্বাস নিন এবং ধীরে প্রায় ৬ গোনা পর্যন্ত শ্বাস ছেড়ে দিন। শ্বাস আটকে রাখার কোনো প্রয়োজন নেই।',
        'শ্বাসে মনোযোগ দিলে যদি মাথা ঘোরে, অস্বস্তি লাগে বা চাপ বাড়ে, তাহলে সাথে সাথে থামুন। ধীর শ্বাস অনেকগুলো উপায়ের একটি মাত্র — এটি বাধ্যতামূলক নয়; কোনো কোনো দিন গ্রাউন্ডিং বা হালকা নড়াচড়া আপনার জন্য বেশি ভালো লাগতে পারে।',
      ],
    },
    keyTakeaway: {
      en: 'A softer, slightly longer exhale may help your body settle gradually — keep it easy and stop anytime.',
      bn: 'নরম ও একটু লম্বা শ্বাস ছাড়া শরীরকে ধীরে শান্ত হতে সাহায্য করতে পারে — সহজ রাখুন এবং যেকোনো সময় থামুন।',
    },
    practice: {
      label: {
        en: 'Open Calm 4–6 breathing',
        bn: 'শান্ত ৪–৬ শ্বাস খুলুন',
      },
      instruction: {
        en: 'Try 2 to 5 easy minutes of 4–6 breathing in Practice Studio. You can stop whenever you like.',
        bn: 'প্র্যাকটিস স্টুডিওতে ২ থেকে ৫ মিনিট সহজভাবে ৪–৬ শ্বাস চেষ্টা করুন। চাইলে যেকোনো সময় থামতে পারেন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'calm-breath-46',
        searchHint: 'Calm 4–6 breathing',
      },
    },
    reflectionPrompt: {
      en: 'Did slower exhales feel neutral, settling, or not quite right for you today?',
      bn: 'ধীর শ্বাস ছাড়া আজ আপনার কাছে সাধারণ, আরামদায়ক, নাকি তেমন মানানসই নয় বলে মনে হয়েছে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: notice what fit your body…',
      bn: 'ঐচ্ছিক: শরীর কীভাবে সাড়া দিয়েছে লিখুন…',
    },
  },
  {
    day: 3,
    id: 'day-03-sensory-grounding',
    category: 'grounding',
    readMinutes: 2,
    title: {
      en: 'Coming back through your senses',
      bn: 'ইন্দ্রিয়ের মাধ্যমে বর্তমানে ফেরা',
    },
    tagline: {
      en: 'Anchoring scattered attention to the physical room around you right now.',
      bn: 'ছড়িয়ে পড়া মনোযোগকে এখনকার চারপাশের বাস্তব পরিবেশে ফিরিয়ে আনা।',
    },
    paragraphs: {
      en: [
        'When worry pulls your mind into “what-if” futures, your senses remain firmly in the present room. Sensory grounding gives your mind something simple, concrete, and neutral to hold onto.',
        'The 5-4-3-2-1 guide walks softly through sight, touch, sound, smell, and taste. You do not need to finish every step — even noticing two colors in the room or feeling your feet against the floor counts.',
        'If closing your eyes raises tension, keep your eyes open and pick one steady object to inspect: its edges, shadows, and temperature.',
      ],
      bn: [
        'দুশ্চিন্তা যখন মনকে ভবিষ্যতের “যদি এমন হয়” ভাবনায় টেনে নিয়ে যায়, তখনও আপনার ইন্দ্রিয়গুলো বর্তমান ঘরেই থাকে। ইন্দ্রিয়ভিত্তিক গ্রাউন্ডিং মনকে ধরে রাখার জন্য একটি সহজ, বাস্তব ও নিরপেক্ষ আশ্রয় দেয়।',
        '৫-৪-৩-২-১ অনুশীলনটি ধীরে ধীরে দেখা, স্পর্শ, শব্দ, গন্ধ ও স্বাদের দিকে মনোযোগ নিয়ে যায়। সবগুলো ধাপ শেষ করা জরুরি নয় — ঘরের দুটি রঙ খেয়াল করা বা মেঝেতে পায়ের পাতার স্পর্শ বোঝাই যথেষ্ট।',
        'চোখ বন্ধ করলে অস্বস্তি বাড়লে চোখ খোলা রাখুন এবং কাছের যেকোনো একটি স্থির জিনিসের কিনারা, ছায়া বা তাপমাত্রা লক্ষ করুন।',
      ],
    },
    keyTakeaway: {
      en: 'Notice what is concrete right here — grounding shifts attention gently without fighting anxious thoughts.',
      bn: 'এখন এখানে যা বাস্তব তা খেয়াল করুন — গ্রাউন্ডিং ভয়ের চিন্তার সঙ্গে লড়াই না করে মনোযোগকে আলতো করে সরিয়ে আনে।',
    },
    practice: {
      label: {
        en: 'Open 5-4-3-2-1 grounding',
        bn: '৫-৪-৩-২-১ গ্রাউন্ডিং খুলুন',
      },
      instruction: {
        en: 'Walk through the five senses card in Practice Studio at your own speed.',
        bn: 'প্র্যাকটিস স্টুডিওতে নিজের গতিতে পাঁচ ইন্দ্রিয়ের কার্ডটি অনুসরণ করুন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'five-senses',
        searchHint: '5-4-3-2-1 grounding',
      },
    },
    reflectionPrompt: {
      en: 'Which sense (sight, touch, sound, smell, or taste) felt easiest to notice?',
      bn: 'কোন ইন্দ্রিয়টি (দেখা, স্পর্শ, শব্দ, গন্ধ বা স্বাদ) খেয়াল করা সবচেয়ে সহজ মনে হয়েছে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: e.g. cool wall, fan sound…',
      bn: 'ঐচ্ছিক: যেমন ঠান্ডা দেয়াল, ফ্যানের শব্দ…',
    },
  },
  {
    day: 4,
    id: 'day-04-muscle-release',
    category: 'body',
    readMinutes: 2,
    title: {
      en: 'Letting go of hidden body tension',
      bn: 'শরীরে জমে থাকা চাপ ঢিলে করা',
    },
    tagline: {
      en: 'Noticing raised shoulders, clenched jaws, and tight hands — then releasing them gently.',
      bn: 'উঁচু হয়ে থাকা কাঁধ, শক্ত চোয়াল বা মুঠি বাঁধা হাত খেয়াল করে ধীরে আলগা করা।',
    },
    paragraphs: {
      en: [
        'Prolonged stress often leaves muscles quietly braced even when you think you are resting. Raised shoulders, a tight jaw, and wrinkled brows send subtle “stay on guard” feedback back to the brain.',
        'Gentle tension-and-release teaches your body the physical contrast between bracing and letting go. Keep the squeeze light — never push into pain or cramp.',
        'Even on busy days, a 30-second shoulder drop and soft jaw check can interrupt hours of unconscious guarding.',
      ],
      bn: [
        'দীর্ঘ সময় মানসিক চাপ থাকলে বিশ্রামের সময়ও অনেক পেশি অজান্তে শক্ত হয়ে থাকে। উঁচু কাঁধ, চেপে ধরা চোয়াল বা কুঁচকানো কপাল মস্তিষ্কে “সতর্ক থাকুন” ধরনের সূক্ষ্ম সংকেত পাঠাতে থাকে।',
        'আলতো করে পেশি টানটান করে ছেড়ে দিলে শরীর চাপ ও শিথিলতার পার্থক্য বুঝতে শেখে। চাপটি খুব হালকা রাখুন — কখনোই ব্যথা বা টান লাগা পর্যন্ত জোর করবেন না।',
        'ব্যস্ত দিনেও মাত্র ৩০ সেকেন্ড কাঁধ নামিয়ে চোয়াল ঢিলে করার ছোট্ট বিরতি দীর্ঘ সময়ের অজানা টান কমাতে সাহায্য করতে পারে।',
      ],
    },
    keyTakeaway: {
      en: 'Relaxation is a physical cue you can practice softly — drop your shoulders and soften your jaw whenever you remember.',
      bn: 'শিথিলতা একটি শারীরিক সংকেত যা মৃদুভাবে চর্চা করা যায় — মনে পড়লেই কাঁধ নামান ও চোয়াল ঢিলে করুন।',
    },
    practice: {
      label: {
        en: 'Open shoulder drop & jaw release',
        bn: 'কাঁধ নামানো ও চোয়াল শিথিল খুলুন',
      },
      instruction: {
        en: 'Try the quick 3-minute shoulder and jaw release exercise in Practice Studio.',
        bn: 'প্র্যাকটিস স্টুডিওতে ৩ মিনিটের কাঁধ ও চোয়াল শিথিল করার অনুশীলনটি চেষ্টা করুন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'shoulder-drop',
        searchHint: 'Shoulder drop & jaw release',
      },
    },
    reflectionPrompt: {
      en: 'Where in your body did you notice the most tension holding on today?',
      bn: 'আজ শরীরের কোন জায়গায় সবচেয়ে বেশি টানটান ভাব জমে থাকতে দেখেছেন?',
    },
    reflectionPlaceholder: {
      en: 'Optional: shoulders, jaw, hands, belly…',
      bn: 'ঐচ্ছিক: কাঁধ, চোয়াল, হাত, পেট…',
    },
  },
  {
    day: 5,
    id: 'day-05-cognitive-defusion',
    category: 'cbt',
    readMinutes: 3,
    title: {
      en: 'Creating gentle distance from scary thoughts',
      bn: 'ভয়ের চিন্তা থেকে মৃদু দূরত্ব তৈরি করা',
    },
    tagline: {
      en: 'Seeing a frightening thought as a passing mental event rather than a certainty.',
      bn: 'ভয়ের চিন্তাকে নিশ্চিত সত্য না ভেবে মনে আসা একটি ক্ষণস্থায়ী ঘটনা হিসেবে দেখা।',
    },
    paragraphs: {
      en: [
        'Anxious thoughts arrive wearing urgent, convincing clothes. When your mind says “I cannot handle this”, it is tempting to argue with it or treat it as a proven prediction.',
        'Cognitive defusion offers a quieter move: add a gentle prefix — “I notice I am having the thought that…” That tiny phrase creates just enough space to observe the sentence without obeying or fighting it.',
        'You do not have to force positive thoughts. A neutral label (“that is a worry story” or “my mind is predicting the worst again”) often softens the grip faster than debate.',
      ],
      bn: [
        'উদ্বেগের চিন্তাগুলো খুব জরুরি ও বিশ্বাসযোগ্য ভঙ্গিতে আসে। মন যখন বলে “আমি এটি সামলাতে পারব না”, তখন সেটির সঙ্গে তর্ক করতে বা এটিকে নিশ্চিত ভবিষ্যদ্বাণী ভাবতে ইচ্ছা করে।',
        'কগনিটিভ ডিফিউশন একটি শান্ত পথ দেখায়: চিন্তার আগে ছোট্ট একটি বাক্য যোগ করুন — “আমি খেয়াল করছি, আমার মনে এই চিন্তাটি আসছে যে…”। এই সামান্য দূরত্ব চিন্তাটির সঙ্গে লড়াই না করে সেটিকে লক্ষ করার সুযোগ দেয়।',
        'জোর করে ইতিবাচক চিন্তা ভাবার দরকার নেই। নিরপেক্ষভাবে নাম দেওয়া (“এটি একটি দুশ্চিন্তার গল্প” বা “আমার মন আবার সবচেয়ে খারাপটা ভাবছে”) অনেক সময় তর্ক করার চেয়ে সহজে চাপ কমায়।',
      ],
    },
    keyTakeaway: {
      en: 'A thought is a sentence your mind produced in stress — not an order, and not always a fact.',
      bn: 'চিন্তা হলো চাপের সময় মনের তৈরি একটি বাক্য — এটি কোনো নির্দেশ নয়, আর সবসময় সত্যও নয়।',
    },
    practice: {
      label: {
        en: 'Open Thought labeling',
        bn: 'চিন্তাকে নাম দেওয়া খুলুন',
      },
      instruction: {
        en: 'Walk through the Thought labeling card in Practice Studio using one small worry.',
        bn: 'একটি ছোট দুশ্চিন্তা নিয়ে প্র্যাকটিস স্টুডিওর চিন্তাকে নাম দেওয়ার কার্ডটি অনুসরণ করুন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'thought-labeling',
        searchHint: 'Thought labeling',
      },
    },
    reflectionPrompt: {
      en: 'What is one sticky worry sentence you can rewrite starting with “I am having the thought that…”?',
      bn: 'কোন একটি লেগে থাকা দুশ্চিন্তার বাক্যকে “আমার মনে এই চিন্তাটি আসছে যে…” দিয়ে নতুন করে লিখতে পারেন?',
    },
    reflectionPlaceholder: {
      en: 'Optional: rewrite one short thought…',
      bn: 'ঐচ্ছিক: একটি ছোট চিন্তা নতুন করে লিখুন…',
    },
  },
  {
    day: 6,
    id: 'day-06-balanced-thoughts',
    category: 'cbt',
    readMinutes: 3,
    title: {
      en: 'Checking the thought gently',
      bn: 'চিন্তাটিকে শান্তভাবে যাচাই করা',
    },
    tagline: {
      en: 'Finding a fair, balanced perspective instead of jumping to the scariest conclusion.',
      bn: 'সবচেয়ে ভয়ের সিদ্ধান্তে না গিয়ে একটি ন্যায্য ও ভারসাম্যপূর্ণ দৃষ্টিভঙ্গি খোঁজা।',
    },
    paragraphs: {
      en: [
        'Under stress, the brain leans toward worst-case shortcuts. In CBT-style reflection, we do not replace fear with fake cheerfulness — we ask what is fair and realistic.',
        'Three calm questions help: (1) What fact supports this scary thought? (2) What fact or past experience shows another side? (3) What would I tell a close friend saying this exact sentence?',
        'If you are a guest without a journal account, you can answer the reflection prompt right below — it stays privately on this device. Signed-in users can also open the full Thought Journal.',
      ],
      bn: [
        'মানসিক চাপের সময় মস্তিষ্ক সবচেয়ে খারাপ সম্ভাবনার দিকেই দ্রুত ঝুঁকে পড়ে। CBT-ধাঁচের ভাবনায় আমরা ভয়কে কৃত্রিম হাসি দিয়ে ঢেকে দিই না — বরং ন্যায্য ও বাস্তবসম্মত দিকটি খুঁজি।',
        'তিনটি শান্ত প্রশ্ন সাহায্য করে: (১) কোন বাস্তব তথ্য এই ভয়ের চিন্তাকে সমর্থন করে? (২) কোন তথ্য বা আগের অভিজ্ঞতা অন্য দিকটি দেখায়? (৩) কাছের কোনো বন্ধু এই একই কথা বললে আমি তাঁকে কী বলতাম?',
        'আপনি অতিথি মোডে থাকলে নিচের প্রতিফলন বক্সেই লিখতে পারেন — এটি কেবল আপনার এই ডিভাইসেই ব্যক্তিগতভাবে থাকে। সাইন ইন করা থাকলে পূর্ণ ভাবনার জার্নালও খুলতে পারেন।',
      ],
    },
    keyTakeaway: {
      en: 'Balanced thinking is realistic and kind — not “everything is perfect”, just “there may be a steadier way to read this moment.”',
      bn: 'ভারসাম্যপূর্ণ চিন্তা বাস্তবসম্মত ও সদয় — “সব ঠিক আছে” বলা নয়, বরং “এই মুহূর্তটিকে দেখার আরও শান্ত একটি উপায় থাকতে পারে।”',
    },
    practice: {
      label: {
        en: 'Open Thought Journal',
        bn: 'ভাবনার জার্নাল খুলুন',
      },
      instruction: {
        en: 'Note one stressful thought in Thought Journal (guests can write in the reflection box below instead).',
        bn: 'ভাবনার জার্নালে একটি চাপের চিন্তা লিখুন (অতিথি হলে নিচের প্রতিফলন বক্সেই লিখতে পারেন)।',
      },
      target: { kind: 'tab', tab: 'journal' },
    },
    reflectionPrompt: {
      en: 'What is a slightly fairer sentence you could offer yourself after a hard worry?',
      bn: 'কঠিন কোনো দুশ্চিন্তার পর নিজেকে দেওয়ার মতো তুলনামূলকভাবে ন্যায্য একটি বাক্য কী হতে পারে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: write a balanced line…',
      bn: 'ঐচ্ছিক: একটি ভারসাম্যপূর্ণ লাইন লিখুন…',
    },
  },
  {
    day: 7,
    id: 'day-07-interoceptive-education',
    category: 'psychoeducation',
    readMinutes: 3,
    title: {
      en: 'Understanding normal body sensations',
      bn: 'সাধারণ শারীরিক অনুভূতি সম্পর্কে জানা',
    },
    tagline: {
      en: 'Gentle education on why fast heartbeats or warmth feel startling — with no unguided exposure.',
      bn: 'দ্রুত হৃদস্পন্দন বা গরম ভাব কেন চমকে দিতে পারে তার মৃদু ধারণা — কোনো নির্দেশনাহীন এক্সপোজার ছাড়াই।',
    },
    paragraphs: {
      en: [
        'After experiencing panic, many people naturally become extra observant of internal signals: a skipped beat, warm cheeks, tingling fingers, butterflies in the stomach, or mild dizziness after standing up.',
        'Everyday life produces those exact sensations for completely ordinary reasons — caffeine, warm weather, climbing stairs, poor sleep, low hydration, or digestion. When your alarm system is on edge, noticing them can feel alarming even when the trigger is ordinary.',
        'This lesson is education only. We do NOT include unguided interoceptive exposure exercises (like spinning, hyperventilating, or deliberately triggering dizziness). If you are curious about structured exposure work, please explore it only alongside a licensed mental-health professional.',
      ],
      bn: [
        'প্যানিকের অভিজ্ঞতার পর অনেকেই স্বাভাবিকভাবেই শরীরের ভেতরের সংকেতের প্রতি খুব সতর্ক হয়ে ওঠেন: হৃদস্পন্দনের একটু পরিবর্তন, গাল গরম হওয়া, আঙুল ঝিনঝিন করা, পেটে অস্বস্তি বা হঠাৎ উঠে দাঁড়ালে সামান্য মাথা ঘোরা।',
        'দৈনন্দিন জীবনে একদম সাধারণ কারণেও ঠিক এই অনুভূতিগুলো হয় — চা-কফি, গরম আবহাওয়া, সিঁড়ি দিয়ে ওঠা, কম ঘুম, পানি কম খাওয়া বা হজমের কারণে। সতর্কতা ব্যবস্থা বেশি সংবেদনশীল থাকলে সাধারণ কারণেও এগুলো ভয়ের মনে হতে পারে।',
        'আজকের পাঠটি কেবলই শিক্ষামূলক। এতে কোনো নির্দেশনাহীন ইন্টারোসেপটিভ এক্সপোজার (যেমন ঘুরে মাথা ঘোরানো বা ইচ্ছা করে দ্রুত শ্বাস নেওয়া) নেই। আপনি কখনো কাঠামোবদ্ধ এক্সপোজার কাজ করতে চাইলে অনুগ্রহ করে একজন নিবন্ধিত মানসিক স্বাস্থ্য পেশাদারের সঙ্গেই তা করুন।',
      ],
    },
    keyTakeaway: {
      en: 'Noticing a body sensation is information to check calmly — never automatically proof of danger, and never something to force yourself to trigger alone.',
      bn: 'কোনো শারীরিক অনুভূতি টের পাওয়া শান্তভাবে যাচাই করার একটি তথ্য মাত্র — তা নিজে থেকেই বিপদের প্রমাণ নয়, আর একা একা জোর করে তা তৈরি করারও কোনো দরকার নেই।',
    },
    safetyNote: {
      en: 'Education only — no unguided exposure exercises. If a physical symptom is new, intense, chest-related, causes fainting, or worries you, seek medical evaluation or call 999 promptly.',
      bn: 'কেবল শিক্ষামূলক — কোনো নির্দেশনাহীন এক্সপোজার অনুশীলন নয়। কোনো শারীরিক লক্ষণ নতুন, তীব্র, বুক-সম্পর্কিত, অজ্ঞান হওয়ার মতো বা উদ্বেগজনক হলে দ্রুত চিকিৎসকের পরামর্শ নিন অথবা 999-এ কল করুন।',
    },
    practice: {
      label: {
        en: 'Open Gentle body scan',
        bn: 'মৃদু বডি স্ক্যান খুলুন',
      },
      instruction: {
        en: 'Simply observe ordinary resting sensations softly — stop immediately if noticing your body raises discomfort.',
        bn: 'বিশ্রামের সময় স্বাভাবিক অনুভূতিগুলো আলতো করে লক্ষ করুন — শরীরে মনোযোগ দিলে অস্বস্তি বাড়লে সাথে সাথে থামুন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'body-scan',
        searchHint: 'Gentle body scan',
      },
    },
    reflectionPrompt: {
      en: 'What ordinary daily factor (sleep, heat, stairs, caffeine) sometimes changes how your body feels?',
      bn: 'কোন সাধারণ দৈনন্দিন কারণ (ঘুম, গরম, সিঁড়ি, চা-কফি) কখনো কখনো আপনার শারীরিক অনুভূতি বদলে দেয়?',
    },
    reflectionPlaceholder: {
      en: 'Optional: list one ordinary factor…',
      bn: 'ঐচ্ছিক: একটি সাধারণ কারণ লিখুন…',
    },
  },
  {
    day: 8,
    id: 'day-08-safety-loops',
    category: 'cbt',
    readMinutes: 2,
    title: {
      en: 'Noticing checking and safety loops',
      bn: 'বারবার যাচাই ও সুরক্ষা-চক্র খেয়াল করা',
    },
    tagline: {
      en: 'Gentle curiosity around repeated reassurance-seeking or pulse-checking.',
      bn: 'বারবার আশ্বাস খোঁজা বা নাড়ি পরীক্ষা করার অভ্যাসকে সহানুভূতির সঙ্গে লক্ষ করা।',
    },
    paragraphs: {
      en: [
        'It makes total human sense to want certainty when you feel scared: checking your pulse every few minutes, searching symptoms online, or asking others repeatedly “am I okay?”.',
        'Short term, checking often gives a tiny dip in worry. Over time, though, it can quietly train the brain to believe the room was only safe because you checked — keeping the alarm sensitive.',
        'There is no rule forcing you to stop overnight. Start simply by noticing: “Ah, this is a checking urge.” If it feels doable and safe, wait just 60 calm seconds before deciding whether you still want to check.',
      ],
      bn: [
        'ভয় লাগলে নিশ্চয়তা চাইতে চাওয়া খুবই স্বাভাবিক মানবিক অনুভূতি: কয়েক মিনিট পরপর নাড়ি দেখা, অনলাইনে লক্ষণ খোঁজা অথবা বারবার অন্যকে জিজ্ঞেস করা “আমি কি ঠিক আছি?”।',
        'স্বল্পমেয়াদে এভাবে যাচাই করলে দুশ্চিন্তা একটু কমে। কিন্তু দীর্ঘমেয়াদে এটি অজান্তেই মস্তিষ্ককে বিশ্বাস করায় যে কেবল যাচাই করার কারণেই আপনি নিরাপদ ছিলেন — ফলে সতর্কতা সংকেত আরও সংবেদনশীল থাকে।',
        'রাতারাতি সব বন্ধ করার কোনো চাপ নেই। শুরুটা কেবল খেয়াল করা দিয়েই করুন: “আহা, এটি যাচাই করার তাগিদ।” নিরাপদ ও সহজ মনে হলে যাচাই করার আগে মাত্র ৬০ সেকেন্ড শান্তভাবে অপেক্ষা করে দেখুন।',
      ],
    },
    keyTakeaway: {
      en: 'Awareness before action — noticing the urge to check is already a steady step forward.',
      bn: 'কাজের আগে সচেতনতা — যাচাই করার তাগিদটা বুঝতে পারাই একটি স্থির অগ্রগতি।',
    },
    safetyNote: {
      en: 'Waiting a minute applies only to familiar anxious checking urges — never delay real medical care for new, severe, or worsening physical symptoms.',
      bn: 'এক মিনিট অপেক্ষা করার বিষয়টি কেবল পরিচিত উদ্বেগজনিত যাচাইয়ের তাগিদের ক্ষেত্রে — নতুন, তীব্র বা বেড়ে যাওয়া শারীরিক লক্ষণে কখনোই জরুরি চিকিৎসা দেরি করবেন না।',
    },
    practice: {
      label: {
        en: 'Try Cold water reset',
        bn: 'ঠান্ডা পানি দিয়ে রিসেট চেষ্টা করুন',
      },
      instruction: {
        en: 'When a checking urge feels loud, shift briefly to a neutral physical sensation like cool water on your hands.',
        bn: 'যাচাই করার তাগিদ প্রবল লাগলে কিছুক্ষণের জন্য হাতে ঠান্ডা পানির মতো নিরপেক্ষ শারীরিক অনুভূতিতে মনোযোগ সরিয়ে নিন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'cold-water',
        searchHint: 'Cold water reset',
      },
    },
    reflectionPrompt: {
      en: 'Is there one gentle checking habit you noticed yourself reaching for lately?',
      bn: 'ইদানীং কোন একটি যাচাই করার অভ্যাসের দিকে আপনার হাত বারবার যেতে দেখেছেন?',
    },
    reflectionPlaceholder: {
      en: 'Optional: pulse checks, symptom searches…',
      bn: 'ঐচ্ছিক: নাড়ি দেখা, লক্ষণ খোঁজা…',
    },
  },
  {
    day: 9,
    id: 'day-09-worry-postponement',
    category: 'cbt',
    readMinutes: 2,
    title: {
      en: 'Putting worries in a scheduled window',
      bn: 'দুশ্চিন্তার জন্য নির্ধারিত সময় রাখা',
    },
    tagline: {
      en: 'Giving “what-if” loops one calm daytime slot instead of letting them take over all day.',
      bn: '“যদি এমন হয়” চিন্তাগুলোকে সারাদিন দখল করতে না দিয়ে দিনের নির্দিষ্ট একটি শান্ত সময় দেওয়া।',
    },
    paragraphs: {
      en: [
        'Telling yourself “stop worrying” almost never works — trying to push a thought away makes it knock louder.',
        'Worry postponement tries a softer bargain: pick one 10–15 minute slot earlier in the day (never right before bed). When a worry visits outside that window, jot down two or three words and tell yourself kindly: “I will look at this during my worry window.”',
        'Often, by the time that window arrives, half the list has already shrunk or lost urgency — and anything still important gets focused attention instead of leaking across the whole day.',
      ],
      bn: [
        'নিজেকে “দুশ্চিন্তা বন্ধ করুন” বললে প্রায়ই কাজ হয় না — কোনো চিন্তাকে জোর করে সরাতে চাইলে তা আরও জোরে ফিরে আসে।',
        'দুশ্চিন্তা মুলতবি রাখার পদ্ধতিটি অনেক নরম: দিনের আগের দিকে ১০–১৫ মিনিটের একটি সময় বেছে নিন (ঘুমানোর ঠিক আগে নয়)। ওই সময়ের বাইরে দুশ্চিন্তা এলে দুই-তিনটি শব্দ লিখে রেখে নিজেকে শান্তভাবে বলুন: “আমি এটি আমার দুশ্চিন্তার সময়ে দেখব।”',
        'প্রায়ই দেখা যায় ওই সময় আসতে আসতে তালিকার অনেকগুলো দুশ্চিন্তাই ছোট হয়ে গেছে বা জরুরি মনে হচ্ছে না — আর যেগুলো সত্যিই গুরুত্বপূর্ণ, সেগুলো সারাদিন ছড়িয়ে না থেকে এক জায়গায় মনোযোগ পায়।',
      ],
    },
    keyTakeaway: {
      en: 'Park worries rather than fighting them — give them a time slot, not your whole afternoon.',
      bn: 'দুশ্চিন্তার সঙ্গে লড়াই না করে সেগুলোকে পাশে রাখুন — পুরো বিকেল নয়, কেবল একটি নির্ধারিত সময় দিন।',
    },
    practice: {
      label: {
        en: 'Open Scheduled worry time',
        bn: 'নির্ধারিত দুশ্চিন্তার সময় খুলুন',
      },
      instruction: {
        en: 'Review the Scheduled worry time guide in Practice Studio and pick one realistic daytime slot.',
        bn: 'প্র্যাকটিস স্টুডিওতে নির্ধারিত দুশ্চিন্তার সময়ের নির্দেশনাটি দেখুন এবং দিনের একটি বাস্তবসম্মত সময় বেছে নিন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'worry-time',
        searchHint: 'Scheduled worry time',
      },
    },
    reflectionPrompt: {
      en: 'What 10–15 minute daytime window would work best if you wanted to park worries?',
      bn: 'দুশ্চিন্তাগুলো জমিয়ে দেখার জন্য দিনের কোন ১০–১৫ মিনিট সময়টি আপনার জন্য সবচেয়ে সুবিধাজনক হবে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: e.g. 5:30 PM after tea…',
      bn: 'ঐচ্ছিক: যেমন বিকেল ৫:৩০ চায়ের পর…',
    },
  },
  {
    day: 10,
    id: 'day-10-behavioural-activation',
    category: 'self-care',
    readMinutes: 2,
    title: {
      en: 'One tiny action on a heavy day',
      bn: 'ভারী দিনে একটি ছোট্ট কাজ',
    },
    tagline: {
      en: 'Gentle behavioural activation — starting small rather than waiting to feel motivated first.',
      bn: 'উৎসাহ আসার অপেক্ষা না করে খুব ছোট একটি সহজ কাজ দিয়ে শুরু করা।',
    },
    paragraphs: {
      en: [
        'Low mood, exhaustion, and anxiety often whisper: “Wait until you feel better, then do something.” Yet staying curled up shrinking your day can slowly make energy feel even flatter.',
        'Behavioural activation flips the order softly — tiny action can come before motivation. Choose something absurdly small and kind: opening a curtain, sipping a glass of water, walking to the balcony for two minutes, or washing your face.',
        'This is never about productivity, streaks, or pushing through distress. Doing one tiny human thing and resting afterwards is a complete win.',
      ],
      bn: [
        'মন খারাপ, ক্লান্তি বা উদ্বেগ প্রায়ই ফিসফিস করে বলে: “আগে ভালো লাগুক, তারপর কিছু করবেন।” কিন্তু দিনটাকে ক্রমশ ছোট করে আনলে শক্তি অনেক সময় আরও কমে যেতে থাকে।',
        'বিহেভিয়ারাল অ্যাক্টিভেশন ক্রমটি একটু নরমভাবে উল্টে দেয় — উৎসাহের আগে ছোট্ট একটি কাজ আসতে পারে। খুব ছোট ও সদয় কিছু বেছে নিন: পর্দা সরানো, এক গ্লাস পানি খাওয়া, দুই মিনিট বারান্দায় দাঁড়ানো বা মুখে পানি দেওয়া।',
        'এটি মোটেও উৎপাদনশীলতা, স্ট্রিক বা নিজেকে জোর করে ঠেলে দেওয়ার বিষয় নয়। ছোট্ট একটি কাজ করে তারপর বিশ্রাম নেওয়াটাই যথেষ্ট।',
      ],
    },
    keyTakeaway: {
      en: 'Shrink the step until it feels doable today — one glass of water or two minutes of sunlight counts.',
      bn: 'পদক্ষেপটিকে ততটাই ছোট করুন যতটা আজ আপনার পক্ষে সহজ লাগে — এক গ্লাস পানি বা দুই মিনিট রোদও যথেষ্ট।',
    },
    practice: {
      label: {
        en: 'Open Calm games for a gentle reset',
        bn: 'হালকা বিরতির জন্য শান্ত খেলা খুলুন',
      },
      instruction: {
        en: 'Take 2 quiet minutes with a low-pressure calm game, then pick one tiny real-world step (water, light, stretch).',
        bn: 'কোনো চাপ ছাড়াই ২ মিনিট শান্ত একটি খেলা খেলুন, তারপর বাস্তব জীবনের একটি ছোট্ট কাজ (পানি, আলো, হালকা স্ট্রেচ) বেছে নিন।',
      },
      target: { kind: 'practice-games' },
    },
    reflectionPrompt: {
      en: 'What is one tiny, gentle action you could do even on a low-energy day?',
      bn: 'কম শক্তির একটি দিনেও আপনি করতে পারবেন এমন একটি খুব ছোট ও সদয় কাজ কী হতে পারে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: open window, sip water…',
      bn: 'ঐচ্ছিক: জানালা খোলা, পানি খাওয়া…',
    },
  },
  {
    day: 11,
    id: 'day-11-sleep-wind-down',
    category: 'sleep',
    readMinutes: 2,
    title: {
      en: 'Building a quiet sleep wind-down',
      bn: 'ঘুমের আগে শান্ত প্রস্তুতি তৈরি করা',
    },
    tagline: {
      en: 'Easing the nervous system from daytime alertness into rest — without chasing perfect sleep.',
      bn: 'নিখুঁত ঘুমের পেছনে না ছুটে দিনভর সতর্কতা থেকে মন ও শরীরকে ধীরে বিশ্রামের দিকে নিয়ে যাওয়া।',
    },
    paragraphs: {
      en: [
        'Poor sleep and anxiety feed each other gently in both directions: tiring nights make the alarm system jumpier, and an alert mind makes falling asleep harder.',
        'Treat the 30 minutes before bed like dimming a lamp rather than flipping a switch. Lower screens and bright lights, skip stressful news or symptom searches, and repeat one calm cue — warm water, light stretching, or a slow audio track.',
        'If sleep does not arrive easily, drop the pressure to “force” it. Resting quietly in dim light still gives your body recovery; checking the clock repeatedly usually just wakes the alarm.',
      ],
      bn: [
        'কম ঘুম ও উদ্বেগ দুদিক থেকেই একে অন্যকে প্রভাবিত করে: ক্লান্তিকর রাতের পর সতর্কতা ব্যবস্থা বেশি সংবেদনশীল হয়, আবার সজাগ মন ঘুমিয়ে পড়া কঠিন করে তোলে।',
        'ঘুমানোর আগের ৩০ মিনিটকে সুইচ বন্ধ করার বদলে ধীরে আলো কমানোর মতো ভাবুন। স্ক্রিন ও কড়া আলো কমান, চাপের খবর বা লক্ষণ খোঁজা এড়িয়ে চলুন এবং একটি শান্ত অভ্যাস রাখুন — হালকা গরম পানি, মৃদু স্ট্রেচিং বা ধীর কোনো অডিও শোনা।',
        'সহজে ঘুম না এলে জোর করে ঘুমানোর চাপ ছেড়ে দিন। ম্লান আলোয় শান্তভাবে শুয়ে বিশ্রাম নিলেও শরীর কিছুটা আরাম পায়; বারবার ঘড়ি দেখা কেবল সতর্কতা বাড়িয়ে দেয়।',
      ],
    },
    keyTakeaway: {
      en: 'Aim for a gentle wind-down cue rather than forcing sleep — quiet rest helps even when sleep takes time.',
      bn: 'জোর করে ঘুমানোর বদলে শান্ত প্রস্তুতির দিকে মন দিন — ঘুম আসতে দেরি হলেও নীরব বিশ্রাম উপকারে আসে।',
    },
    practice: {
      label: {
        en: 'Open Calm Breathing audio',
        bn: 'শান্ত শ্বাস-প্রশ্বাসের অডিও খুলুন',
      },
      instruction: {
        en: 'Listen to the gentle 5-minute Calm Breathing audio in Practice Studio — or read along silently with captions.',
        bn: 'প্র্যাকটিস স্টুডিওতে ৫ মিনিটের শান্ত শ্বাস-প্রশ্বাসের অডিও শুনুন — অথবা নীরবে ক্যাপশন দেখে অনুসরণ করুন।',
      },
      target: {
        kind: 'practice-meditation',
        meditationId: 'calm-breathing',
        searchHint: 'Calm Breathing',
      },
    },
    reflectionPrompt: {
      en: 'What is one simple cue you could repeat in the 20–30 minutes before rest?',
      bn: 'ঘুমের আগে ২০–৩০ মিনিটের মধ্যে কোন একটি সহজ শান্ত অভ্যাস আপনি রাখতে পারেন?',
    },
    reflectionPlaceholder: {
      en: 'Optional: dim light, put phone away…',
      bn: 'ঐচ্ছিক: আলো কমানো, ফোন দূরে রাখা…',
    },
  },
  {
    day: 12,
    id: 'day-12-self-compassion',
    category: 'self-care',
    readMinutes: 2,
    title: {
      en: 'Kind self-talk and permission to pause',
      bn: 'নিজের সঙ্গে সদয় কথা ও থামার অনুমতি',
    },
    tagline: {
      en: 'Dropping the harsh second layer of frustration about feeling anxious.',
      bn: 'উদ্বেগ হচ্ছে বলে নিজের প্রতি বিরক্ত হওয়ার বাড়তি বোঝাটি নামিয়ে রাখা।',
    },
    paragraphs: {
      en: [
        'Panic is already hard enough on its own. Many people then add a painful second layer: “Why am I still like this?” or “I should be stronger by now.”',
        'That harsh inner voice tends to keep the alarm system buzzing longer. Self-compassion is not ignoring problems — it is simply speaking to yourself with the warmth you would naturally offer a scared friend.',
        'Next time a difficult moment arrives, try three quiet words: “This is hard. Others feel this too. May I give myself a small kindness right now.”',
      ],
      bn: [
        'প্যানিকের অভিজ্ঞতা নিজেই যথেষ্ট কঠিন। অনেকেই তার ওপর আরেকটি কষ্টকর বোঝা চাপান: “আমি এখনও এমন কেন?” বা “আমার আরও শক্ত হওয়া উচিত ছিল।”',
        'নিজের প্রতি এই কঠোর কণ্ঠস্বর সতর্কতা ব্যবস্থাকে আরও বেশি সময় সক্রিয় রাখে। নিজের প্রতি মমতা মানে সমস্যা এড়িয়ে যাওয়া নয় — বরং ভয় পাওয়া একজন বন্ধুকে যে উষ্ণতায় বলতেন, নিজের সঙ্গেও সেভাবে কথা বলা।',
        'পরের বার কঠিন মুহূর্ত এলে মনে মনে বলার চেষ্টা করুন: “এটি সত্যিই কঠিন। আরও অনেকেই এমন অনুভব করেন। এই মুহূর্তে আমি যেন নিজের প্রতি একটু সদয় হতে পারি।”',
      ],
    },
    keyTakeaway: {
      en: 'You are allowed to pause without earning it — kindness lowers the extra stress layered on top of fear.',
      bn: 'বিরতি নেওয়ার জন্য আলাদা কোনো যোগ্যতা প্রমাণ করতে হয় না — সদয়তা ভয়ের ওপর জমে থাকা বাড়তি চাপ কমায়।',
    },
    practice: {
      label: {
        en: 'Open Self-compassion pause',
        bn: 'নিজের প্রতি মমতার বিরতি খুলুন',
      },
      instruction: {
        en: 'Try the 4-minute Self-compassion pause in Practice Studio, gently and at your own pace.',
        bn: 'প্র্যাকটিস স্টুডিওতে নিজের গতিতে ৪ মিনিটের নিজের প্রতি মমতার বিরতি অনুশীলনটি চেষ্টা করুন।',
      },
      target: {
        kind: 'practice-technique',
        techniqueId: 'self-compassion',
        searchHint: 'Self-compassion pause',
      },
    },
    reflectionPrompt: {
      en: 'What gentle sentence would you say to a close friend having your exact week?',
      bn: 'আপনার মতোই একটি সপ্তাহ কাটানো কাছের বন্ধুকে আপনি কোন সদয় বাক্যটি বলতেন?',
    },
    reflectionPlaceholder: {
      en: 'Optional: write one kind line…',
      bn: 'ঐচ্ছিক: একটি সদয় লাইন লিখুন…',
    },
  },
  {
    day: 13,
    id: 'day-13-early-signs-toolkit',
    category: 'planning',
    readMinutes: 2,
    title: {
      en: 'Mapping your early signs and calm toolkit',
      bn: 'প্রাথমিক লক্ষণ ও শান্ত থাকার টুলকিট সাজানো',
    },
    tagline: {
      en: 'Gathering the 2–4 small steps that genuinely felt usable for you.',
      bn: 'যে ২–৪টি ছোট পদক্ষেপ সত্যিই আপনার কাজে এসেছে, সেগুলো এক জায়গায় সাজিয়ে রাখা।',
    },
    paragraphs: {
      en: [
        'By now you have tried breathing, grounding, body release, thought labeling, worry windows, tiny actions, sleep wind-down, and self-compassion. Not every tool fits every person — and that is completely okay.',
        'When your mind is calm, notice your personal early signs (tight jaw, rushing thoughts, skipping meals, late-night scrolling) and pick just 2 or 3 steps that felt genuinely doable during past waves.',
        'Keeping a short personal Calm Plan ready means you do not have to think from scratch during a hard moment.',
      ],
      bn: [
        'এতদিনে আপনি শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, পেশি শিথিলকরণ, চিন্তাকে নাম দেওয়া, দুশ্চিন্তার সময়, ছোট কাজ, ঘুমের প্রস্তুতি ও নিজের প্রতি মমতা — সবই দেখেছেন। সব কৌশল সবার সাথে মানায় না — সেটি একদম স্বাভাবিক।',
        'মন শান্ত থাকা অবস্থায় নিজের প্রাথমিক সংকেতগুলো খেয়াল করুন (শক্ত চোয়াল, দ্রুত চিন্তা, খাওয়া বাদ পড়া, গভীর রাতের স্ক্রলিং) এবং কেবল ২–৩টি পদক্ষেপ বেছে নিন যেগুলো আপনার কাছে সত্যিই ব্যবহারযোগ্য মনে হয়েছে।',
        'আগে থেকে একটি ছোট শান্ত পরিকল্পনা সাজিয়ে রাখলে কঠিন মুহূর্তে নতুন করে সব ভাবতে হয় না।',
      ],
    },
    keyTakeaway: {
      en: 'A small, familiar 3-step plan beats a giant list you forget during stress.',
      bn: 'চাপের সময় ভুলে যাওয়ার মতো বড় তালিকার চেয়ে ছোট ও পরিচিত ৩টি ধাপের পরিকল্পনা অনেক বেশি কাজে আসে।',
    },
    practice: {
      label: {
        en: 'Open My calm plan',
        bn: 'আমার শান্ত পরিকল্পনা খুলুন',
      },
      instruction: {
        en: 'Pick 2–5 calm steps you want one tap away on your personal Calm Plan screen.',
        bn: 'আপনার ব্যক্তিগত শান্ত পরিকল্পনা পাতায় এক ট্যাপেই পাওয়ার জন্য ২–৫টি ধাপ বেছে রাখুন।',
      },
      target: { kind: 'more', view: 'calm-plan' },
    },
    reflectionPrompt: {
      en: 'Which 2 or 3 tools from this path felt most natural to reach for first?',
      bn: 'এই পথের কোন ২–৩টি কৌশল সবার আগে ব্যবহার করতে আপনার সবচেয়ে স্বাভাবিক মনে হয়েছে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: your top 2–3 tools…',
      bn: 'ঐচ্ছিক: আপনার পছন্দের ২–৩টি কৌশল…',
    },
  },
  {
    day: 14,
    id: 'day-14-maintenance-plan',
    category: 'planning',
    readMinutes: 3,
    title: {
      en: 'Keeping steady & knowing when to reach out',
      bn: 'স্থির থাকা ও কখন সাহায্য চাইবেন তা জানা',
    },
    tagline: {
      en: 'A calm maintenance and relapse-prevention note — plus real-world support reminders.',
      bn: 'স্থির থাকার ও পুনরায় উদ্বেগ বাড়লে সামলানোর শান্ত পরিকল্পনা এবং বাস্তব সহায়তার স্মরণ।',
    },
    paragraphs: {
      en: [
        'Completing 14 days does not mean anxiety will never visit again — and a bumpy week does not erase anything you learned here. Recovery rarely travels in a straight line.',
        'For gentle maintenance, pick one tiny anchor you enjoy keeping (a calm song, a 3-minute exhale, a short bedtime routine, or checking in with someone you trust). If an intense wave returns, treat it as a cue to revisit your Calm Plan, not as failure.',
        'Self-help tools work best alongside real human care when panic keeps interrupting daily life. Consider talking with a licensed doctor or mental-health professional. For urgent danger or worrying physical symptoms, call 999 first (free, 24/7). To talk with someone at Kaan Pete Roi, call 09612-119911 (daily 3pm–3am; standard call charges may apply).',
      ],
      bn: [
        '১৪ দিন শেষ করা মানেই উদ্বেগ আর কখনো ফিরে আসবে না এমন নয় — আর কঠিন একটি সপ্তাহ আপনার শেখা কোনো কিছু মুছেও দেয় না। ভালো থাকার পথ খুব কম সময়ই সরলরেখায় চলে।',
        'স্থির থাকার জন্য একটি ছোট ও সহজ অভ্যাস বেছে রাখুন যা আপনার ভালো লাগে (শান্ত একটি গান, ৩ মিনিট ধীর শ্বাস, ঘুমের আগের ছোট রুটিন বা বিশ্বস্ত কারও সঙ্গে কথা বলা)। কখনো তীব্র ঢেউ ফিরে এলে এটিকে ব্যর্থতা না ভেবে শান্ত পরিকল্পনায় ফেরার সংকেত হিসেবে দেখুন।',
        'প্যানিক যদি প্রতিদিনের জীবনে বাধা সৃষ্টি করতে থাকে, তবে বাস্তব মানুষের সহায়তার পাশাপাশি একজন নিবন্ধিত চিকিৎসক বা মানসিক স্বাস্থ্য পেশাদারের সঙ্গে কথা বলার বিষয়টি ভাবতে পারেন। জরুরি বিপদ বা উদ্বেগজনক শারীরিক লক্ষণে প্রথমে 999-এ কল করুন (বিনামূল্যে, ২৪/৭)। কান পেতে রই-এ কথা বলতে কল করুন 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা; সাধারণ কল চার্জ প্রযোজ্য হতে পারে)।',
      ],
    },
    keyTakeaway: {
      en: 'A setback is a moment to pause and return to one small skill — never a reset to zero.',
      bn: 'পিছিয়ে পড়া মানে শূন্য থেকে শুরু করা নয় — বরং একটু থেমে একটি ছোট দক্ষতায় ফিরে আসার মুহূর্ত।',
    },
    safetyNote: {
      en: 'This path is self-help education only, not clinical care or treatment. For urgent danger or concerning symptoms, call 999 (free, 24/7). Kaan Pete Roi: 09612-119911 (daily 3pm–3am; not free, not 24/7).',
      bn: 'এই পথটি কেবল স্ব-সহায়তা শিক্ষা; এটি চিকিৎসা নয়। জরুরি বিপদ বা উদ্বেগজনক লক্ষণে 999-এ কল করুন (বিনামূল্যে, ২৪/৭)। কান পেতে রই: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা; বিনামূল্যে নয়, ২৪/৭ নয়)।',
    },
    practice: {
      label: {
        en: 'Review Medicine & routine reminders',
        bn: 'ওষুধ ও রুটিন রিমাইন্ডার দেখুন',
      },
      instruction: {
        en: 'Optionally set a gentle daily wind-down or breathing reminder in Medicine & routine.',
        bn: 'চাইলে ওষুধ ও রুটিন অংশে ঘুমের প্রস্তুতি বা শ্বাসের একটি মৃদু দৈনিক রিমাইন্ডার যোগ করতে পারেন।',
      },
      target: { kind: 'more', view: 'routine' },
    },
    reflectionPrompt: {
      en: 'Who or what will remind you that pausing and asking for support is always allowed?',
      bn: 'থামা এবং সাহায্য চাওয়া সবসময়ই স্বাভাবিক — এই কথাটি আপনাকে কে বা কী মনে করিয়ে দেবে?',
    },
    reflectionPlaceholder: {
      en: 'Optional: a trusted person, note, or cue…',
      bn: 'ঐচ্ছিক: একজন বিশ্বস্ত মানুষ, নোট বা সংকেত…',
    },
  },
];

export const TOTAL_SKILL_DAYS = CALM_SKILLS_DAYS.length;

export function getSkillDay(day: number): SkillDay | undefined {
  return CALM_SKILLS_DAYS.find((d) => d.day === day);
}
