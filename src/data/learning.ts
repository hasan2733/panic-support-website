/**
 * Learning library content.
 *
 * Summaries and key takeaways are written in our own words — we do NOT copy
 * full copyrighted books or workbooks. Each resource links to its official
 * source where the full material lives.
 */

import { BOOK_CHAPTERS, RESOURCE_CHAPTERS } from './learningChapters';

export interface LearningResource {
  id: string;
  title: string;
  source: string;
  sourceUrl: string;
  tagline: string;
  /** Bangla (Bengali script) version of `tagline`. */
  taglineBn: string;
  summary: string[];
  /** Bangla (Bengali script) version of `summary`, in our own words (#129). */
  summaryBn: string[];
  keyPoints: string[];
  /** Bangla version of `keyPoints`, same length and order. */
  keyPointsBn: string[];
  reflectionPrompt: string;
  /** Bangla version of `reflectionPrompt`. */
  reflectionPromptBn: string;
  sourceChecked: string;
}

export const LEARNING_RESOURCES: LearningResource[] = [
  {
    id: 'cci-panic',
    title: 'When Panic Attacks',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Panic',
    tagline: 'A free CBT workbook: how panic develops and how to dismantle it.',
    taglineBn: 'বিনামূল্যের CBT ওয়ার্কবুক: প্যানিক কীভাবে তৈরি হয় আর কীভাবে তা ভাঙা যায়।',
    summary: [
      'This free workbook explains panic as a misfiring of the body\u2019s alarm system: ordinary physical sensations get interpreted as catastrophic threats ("I\u2019m dying", "I\u2019m losing control"), which spikes fear, which intensifies the sensations — the panic cycle.',
      'It walks you through identifying your own catastrophic interpretations, testing them against evidence, dropping "safety behaviours" (things you do to prevent the feared catastrophe, which secretly keep the fear alive), and gradually facing avoided situations.',
    ],
    summaryBn: [
      'এই বিনামূল্যের ওয়ার্কবুকটি প্যানিককে শরীরের অ্যালার্ম ব্যবস্থার ভুল সংকেত হিসেবে ব্যাখ্যা করে: ক্ষতিহীন শারীরিক অনুভূতিকে আমরা ভয়ংকর বিপদ ভেবে বসি (“আমি মারা যাচ্ছি”, “আমি নিয়ন্ত্রণ হারাচ্ছি”), তাতে ভয় বাড়ে, আর ভয় বাড়লে অনুভূতিগুলোও আরও তীব্র হয় — এটাই প্যানিক চক্র।',
      'এতে নিজের ভয়ংকর ব্যাখ্যাগুলো চেনা, প্রমাণ দিয়ে সেগুলো যাচাই করা, “নিরাপত্তা আচরণ” (ভয়ের ঘটনা ঠেকাতে করা কাজ, যা গোপনে ভয়টাকে বাঁচিয়ে রাখে) ছাড়া, আর ধীরে ধীরে এড়িয়ে চলা পরিস্থিতির মুখোমুখি হওয়ার ধাপগুলো দেখানো হয়েছে।',
    ],
    keyPoints: [
      'Panic is often described as the alarm system firing at full volume — very uncomfortable, and panic waves usually ease. But that description cannot rule out a medical problem: new, different or severe symptoms (chest pain, trouble breathing, fainting) need urgent care — call 999 first.',
      'Catastrophic misinterpretation of body sensations is the engine of the panic cycle.',
      'Safety behaviours (always carrying water, never being alone, distraction rituals) maintain panic long-term.',
      'Thought challenging: collect evidence for and against the feared outcome, then write a balanced alternative.',
      'Gradual exposure to avoided situations, done step by step, rebuilds confidence.',
      'Setbacks are part of recovery — have a maintenance plan for them.',
    ],
    keyPointsBn: [
      'প্যানিক অনেক সময় আসল বিপদ না থাকলেও অ্যালার্ম ব্যবস্থা বেজে ওঠা — খুব অস্বস্তিকর, আর প্যানিকের ঢেউ সাধারণত কেটে যায়। তবে এতে শারীরিক সমস্যা নেই বলে নিশ্চিত হওয়া যায় না: নতুন, আগের চেয়ে আলাদা বা গুরুতর লক্ষণ (বুকে ব্যথা, শ্বাস নিতে কষ্ট, অজ্ঞান হয়ে যাওয়া) হলে জরুরি চিকিৎসা নিন — প্রথমে 999-এ কল করুন।',
      'শারীরিক অনুভূতিকে ভয়ংকর বিপদ ভেবে বসাই প্যানিক চক্রের মূল চালিকাশক্তি।',
      'নিরাপত্তা আচরণ (সবসময় পানি সঙ্গে রাখা, কখনো একা না থাকা, মন ঘোরানোর অভ্যাস) দীর্ঘমেয়াদে প্যানিককে বাঁচিয়ে রাখে।',
      'ভাবনা যাচাই: ভয়ের ঘটনার পক্ষে ও বিপক্ষে প্রমাণ জোগাড় করুন, তারপর ভারসাম্যপূর্ণ বিকল্প ব্যাখ্যা লিখুন।',
      'এড়িয়ে চলা পরিস্থিতির মুখোমুখি ধাপে ধাপে হলে আত্মবিশ্বাস ফিরে আসে।',
      'পিছিয়ে পড়া সেরে ওঠারই অংশ — তার জন্য আগে থেকে একটি পরিকল্পনা রাখুন।',
    ],
    reflectionPrompt: 'Which body sensation do you most often read as danger, and what is a calmer explanation for it?',
    reflectionPromptBn: 'কোন শারীরিক অনুভূতিকে আপনি সবচেয়ে বেশি বিপদ বলে মনে করেন, আর তার শান্ত ব্যাখ্যা কী হতে পারে?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'cci-worry',
    title: 'What? Me Worry?!',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Worry-and-Rumination',
    tagline: 'A free workbook for persistent worry and intolerance of uncertainty.',
    taglineBn: 'বারবার দুশ্চিন্তা আর অনিশ্চয়তা সহ্য করতে না পারার জন্য বিনামূল্যের ওয়ার্কবুক।',
    summary: [
      'Many people with panic disorder also live with a background hum of worry — about health, the future, and "what if" scenarios. This workbook targets the worry process itself rather than each individual worry.',
      'It introduces attention training, the difference between productive problem-solving and unproductive rumination, and experiments for responding differently when the mind demands certainty.',
    ],
    summaryBn: [
      'প্যানিক ডিসঅর্ডারে ভোগা অনেকের জীবনেই পেছনে একটা দুশ্চিন্তার গুঞ্জন থাকে — স্বাস্থ্য, ভবিষ্যৎ আর “যদি এমন হয়” জাতীয় ভাবনা নিয়ে। এই ওয়ার্কবুকটি প্রতিটি দুশ্চিন্তা নয়, বরং দুশ্চিন্তা করার প্রক্রিয়াটাকেই লক্ষ্য করে।',
      'এতে মনোযোগের প্রশিক্ষণ, কাজের সমস্যা-সমাধান আর অকাজের বারবার ভাবার (রুমিনেশন) পার্থক্য, আর মন যখন নিশ্চয়তা দাবি করে তখন অন্যভাবে সাড়া দেওয়ার পরীক্ষাগুলো পরিচিত করানো হয়েছে।',
    ],
    keyPoints: [
      'Worry feels useful but mostly functions as avoidance of uncertainty.',
      'Separate solvable problems (make a plan) from unsolvable hypotheticals (let go).',
      'Attention training: deliberately shifting focus weakens worry\u2019s grip.',
      'Challenge positive beliefs about worry ("worrying keeps me prepared").',
      'Postpone worry to a scheduled "worry time" instead of engaging on demand.',
    ],
    keyPointsBn: [
      'দুশ্চিন্তা কাজের মনে হলেও বেশিরভাগ সময় তা অনিশ্চয়তা এড়ানোরই একটি উপায়।',
      'সমাধানযোগ্য সমস্যা (পরিকল্পনা করুন) আর সমাধানহীন কল্পনার (ছেড়ে দিন) মধ্যে পার্থক্য করুন।',
      'মনোযোগের প্রশিক্ষণ: ইচ্ছা করে মনোযোগ অন্যদিকে সরালে দুশ্চিন্তার আঁকড়ে ধরা দুর্বল হয়।',
      'দুশ্চিন্তা নিয়ে ইতিবাচক বিশ্বাসকে প্রশ্ন করুন (“দুশ্চিন্তা করলেই আমি প্রস্তুত থাকি”)।',
      'চাইলেই দুশ্চিন্তায় না জড়িয়ে, নির্দিষ্ট “দুশ্চিন্তার সময়” পর্যন্ত তা পিছিয়ে দিন।',
    ],
    reflectionPrompt: 'Is the worry on your mind today a solvable problem, or a hypothetical you could practise letting go?',
    reflectionPromptBn: 'আজ আপনার মাথায় যে দুশ্চিন্তাটা আছে, সেটা কি সমাধানযোগ্য সমস্যা, নাকি ছেড়ে দেওয়ার অভ্যাস করার মতো একটি কল্পনা?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'cci-health-anxiety',
    title: 'Health Anxiety',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Health-Anxiety',
    tagline: 'For when body sensations trigger frightening health interpretations.',
    taglineBn: 'শারীরিক অনুভূতি থেকে ভয়ংকর স্বাস্থ্য-ভাবনা এলে তার জন্য।',
    summary: [
      'Health anxiety and panic overlap heavily: a skipped heartbeat or dizzy spell gets read as evidence of serious illness, prompting checking, reassurance-seeking, and doctor visits that calm things briefly but reinforce the cycle.',
      'The workbook maps your own vicious cycle — triggers, misinterpretations, checking behaviours — and replaces them with tolerance of uncertainty and attention redirected outward.',
    ],
    summaryBn: [
      'স্বাস্থ্য-উদ্বেগ আর প্যানিক অনেকটাই মিলে যায়: হৃৎস্পন্দন একবার থেমে যাওয়া বা মাথা ঘোরাকে গুরুতর অসুখের প্রমাণ ভেবে বসা হয়, তারপর বারবার পরীক্ষা করা, আশ্বাস খোঁজা আর ডাক্তারের কাছে যাওয়া — যা কিছুক্ষণ শান্ত করলেও চক্রটাকে আরও শক্ত করে।',
      'ওয়ার্কবুকটি আপনার নিজের দুষ্টচক্রের মানচিত্র আঁকে — কোন ঘটনা থেকে শুরু, ভুল ব্যাখ্যা, পরীক্ষা করার আচরণ — আর সেগুলোর বদলে অনিশ্চয়তা সহ্য করা ও মনোযোগ বাইরের দিকে ফেরানোর অভ্যাস গড়ে।',
    ],
    keyPoints: [
      'Body vigilance (scanning for symptoms) manufactures the sensations it fears.',
      'Reassurance-seeking gives short relief and long-term maintenance of anxiety.',
      'Learn the difference between a sensation and its catastrophic meaning.',
      'Reduce checking gradually; track urges without automatically obeying them.',
      'Tolerating "I can\u2019t be 100% sure" is the core skill.',
    ],
    keyPointsBn: [
      'শরীরের দিকে অতিরিক্ত নজর (লক্ষণ খোঁজা) সেই অনুভূতিগুলোই তৈরি করে, যেগুলোকে সে ভয় পায়।',
      'বারবার আশ্বাস খোঁজা সাময়িক স্বস্তি দেয়, কিন্তু দীর্ঘমেয়াদে উদ্বেগ টিকিয়ে রাখে।',
      'একটি অনুভূতি আর তার ভয়ংকর অর্থের মধ্যে পার্থক্য বুঝতে শিখুন।',
      'বারবার পরীক্ষা করা ধীরে ধীরে কমান; তাগিদগুলো লক্ষ করুন, সঙ্গে সঙ্গে মেনে নেবেন না।',
      '“আমি ১০০% নিশ্চিত হতে পারি না” — এটা সহ্য করাই মূল দক্ষতা।',
    ],
    reflectionPrompt: 'What checking or reassurance habit could you gently delay by ten minutes today?',
    reflectionPromptBn: 'আজ কোন পরীক্ষা করা বা আশ্বাস খোঁজার অভ্যাসটি আপনি আলতো করে দশ মিনিট পিছিয়ে দিতে পারেন?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'who-stress',
    title: 'Doing What Matters in Times of Stress',
    source: 'World Health Organization (WHO)',
    sourceUrl: 'https://www.who.int/publications/i/item/9789240003927',
    tagline: 'An illustrated, practical guide to grounding and living by your values.',
    taglineBn: 'নিজেকে স্থির করা আর নিজের মূল্যবোধ অনুযায়ী বাঁচার ছবিসহ ব্যবহারিক গাইড।',
    summary: [
      'This free 132-page illustrated guide from the WHO teaches five core skills: grounding yourself in the present, unhooking from difficult thoughts, making room for painful feelings instead of fighting them, treating yourself with kindness, and acting on your values even while discomfort is present.',
      'It is not panic-specific, which is its strength — it trains the general capacity to carry difficult inner experiences while living a meaningful life.',
    ],
    summaryBn: [
      'বিশ্ব স্বাস্থ্য সংস্থার (WHO) এই বিনামূল্যের ১৩২ পৃষ্ঠার ছবিসহ গাইডটি পাঁচটি মূল দক্ষতা শেখায়: বর্তমানে নিজেকে স্থির করা (গ্রাউন্ডিং), কঠিন ভাবনা থেকে নিজেকে আলাদা করা, কষ্টের অনুভূতির সঙ্গে লড়াই না করে জায়গা দেওয়া, নিজের প্রতি সদয় হওয়া, আর অস্বস্তি থাকলেও নিজের মূল্যবোধ অনুযায়ী কাজ করা।',
      'এটি শুধু প্যানিকের জন্য নয়, সেটাই এর শক্তি — এটি কঠিন ভেতরের অভিজ্ঞতা বয়ে নিয়েও অর্থপূর্ণ জীবন যাপনের সাধারণ সক্ষমতা গড়ে তোলে।',
    ],
    keyPoints: [
      'Grounding: slow down and connect with the present through your senses.',
      'Unhooking: notice difficult thoughts as passing mental events, not commands.',
      'Make room: allow painful feelings to be present without struggling against them.',
      'Self-kindness: respond to yourself as you would to a struggling friend.',
      'Values: choose small actions guided by what matters to you, even with anxiety present.',
    ],
    keyPointsBn: [
      'গ্রাউন্ডিং: ধীরে চলুন আর ইন্দ্রিয় দিয়ে বর্তমানের সঙ্গে যুক্ত হোন।',
      'আলাদা করা: কঠিন ভাবনাকে আদেশ নয়, ক্ষণস্থায়ী মানসিক ঘটনা হিসেবে লক্ষ করুন।',
      'জায়গা দিন: কষ্টের অনুভূতির সঙ্গে লড়াই না করে সেগুলোকে থাকতে দিন।',
      'নিজের প্রতি সদয় হোন: কষ্টে থাকা বন্ধুর সঙ্গে যেমন আচরণ করতেন, নিজের সঙ্গেও তেমন করুন।',
      'মূল্যবোধ: উদ্বেগ থাকলেও আপনার কাছে গুরুত্বপূর্ণ বিষয় অনুযায়ী ছোট ছোট কাজ বেছে নিন।',
    ],
    reflectionPrompt: 'What is one small action today that fits something you value, even if discomfort comes along?',
    reflectionPromptBn: 'আজ এমন একটি ছোট কাজ কী, যা আপনার মূল্যবোধের সঙ্গে মেলে — অস্বস্তি সঙ্গে এলেও?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'nhs-panic',
    title: 'Panic — Self-Help Guide',
    source: 'NHS (UK National Health Service)',
    sourceUrl: 'https://www.nhs.uk/mental-health/conditions/panic-disorder/',
    tagline: 'A clear explainer of the panic cycle plus CBT-based self-help steps.',
    taglineBn: 'প্যানিক চক্রের স্পষ্ট ব্যাখ্যা আর CBT-ভিত্তিক নিজে সাহায্য করার ধাপ।',
    summary: [
      'The NHS guide explains panic attacks plainly: why they happen, the role of adrenaline, and how thoughts and avoidance behaviours keep them going.',
      'It offers practical CBT-based methods — understanding the panic cycle, breathing and relaxation, challenging anxious thoughts, and facing feared situations gradually — plus guidance on when to seek professional help.',
    ],
    summaryBn: [
      'NHS-এর গাইডটি প্যানিক আক্রমণ সহজ ভাষায় ব্যাখ্যা করে: কেন এগুলো হয়, অ্যাড্রেনালিনের ভূমিকা কী, আর ভাবনা ও এড়িয়ে চলার আচরণ কীভাবে এগুলো চালিয়ে যায়।',
      'এতে CBT-ভিত্তিক ব্যবহারিক পদ্ধতি দেওয়া আছে — প্যানিক চক্র বোঝা, শ্বাস ও শিথিলকরণ, উদ্বেগের ভাবনাকে প্রশ্ন করা, আর ধীরে ধীরে ভয়ের পরিস্থিতির মুখোমুখি হওয়া — পাশাপাশি কখন পেশাদার সাহায্য নিতে হবে তার নির্দেশনাও আছে।',
    ],
    keyPoints: [
      'Panic attacks are adrenaline surges; they peak and pass, usually within minutes.',
      'Understanding the fight-or-flight response demystifies the symptoms.',
      'Avoidance shrinks your world; gradual facing expands it again.',
      'Keep a simple record of attacks to spot patterns and progress.',
      'Seek professional help if panic is frequent, or if avoidance is growing.',
    ],
    keyPointsBn: [
      'প্যানিক আক্রমণ হলো অ্যাড্রেনালিনের ঢেউ; এগুলো চরমে উঠে কেটে যায়, সাধারণত কয়েক মিনিটের মধ্যে।',
      'লড়াই-বা-পালানো (fight-or-flight) সাড়া বুঝলে লক্ষণগুলোর রহস্য কমে।',
      'এড়িয়ে চলা আপনার জগৎ ছোট করে; ধীরে ধীরে মুখোমুখি হওয়া তা আবার বড় করে।',
      'আক্রমণগুলোর সহজ হিসাব রাখুন, যাতে ধাঁচ আর অগ্রগতি চোখে পড়ে।',
      'প্যানিক ঘন ঘন হলে, বা এড়িয়ে চলা বাড়তে থাকলে পেশাদার সাহায্য নিন।',
    ],
    reflectionPrompt: 'Which avoided situation feels like a kind, small next step to face gradually?',
    reflectionPromptBn: 'এড়িয়ে চলা কোন পরিস্থিতিটি ধীরে ধীরে মুখোমুখি হওয়ার জন্য সদয়, ছোট পরের ধাপ মনে হয়?',
    sourceChecked: '2026-12-14',
  },
];

export interface BookRec {
  id: string;
  title: string;
  author: string;
  why: string;
  /** Bangla version of `why`. */
  whyBn: string;
}

export const BOOK_RECS: BookRec[] = [
  {
    id: 'mastery-anxiety-panic',
    title: 'Mastery of Your Anxiety and Panic',
    author: 'David H. Barlow & Michelle G. Craske',
    why: 'The structured, treatment-oriented workbook behind the most researched panic program — best if you want a rigorous, step-by-step clinical approach.',
    whyBn: 'সবচেয়ে বেশি গবেষণা হওয়া প্যানিক প্রোগ্রামের পেছনের সাজানো, চিকিৎসা-কেন্দ্রিক ওয়ার্কবুক — কঠোর, ধাপে ধাপে ক্লিনিক্যাল পদ্ধতি চাইলে সবচেয়ে ভালো।',
  },
  {
    id: 'overcoming-panic-agoraphobia',
    title: 'Overcoming Panic and Agoraphobia',
    author: 'Vijaya Manicavasagar & Derrick Silove',
    why: 'Practical CBT strategies specifically for panic and the places or situations you have started to fear and avoid.',
    whyBn: 'প্যানিক আর যেসব জায়গা বা পরিস্থিতিকে আপনি ভয় পেতে ও এড়াতে শুরু করেছেন, সেগুলোর জন্য ব্যবহারিক CBT কৌশল।',
  },
  {
    id: 'panic-attacks-workbook',
    title: 'The Panic Attacks Workbook',
    author: 'David Carbonell',
    why: 'A compassionate, plain-spoken guide to understanding panic and practicing coping skills at your own pace.',
    whyBn: 'প্যানিক বোঝা আর নিজের গতিতে মোকাবিলার দক্ষতা অনুশীলনের জন্য সহানুভূতিশীল, সহজ ভাষার গাইড।',
  },
  {
    id: 'mind-over-mood',
    title: 'Mind Over Mood',
    author: 'Dennis Greenberger & Christine A. Padesky',
    why: 'The classic workbook for thought records and cognitive restructuring — pairs perfectly with this app\u2019s Notes.',
    whyBn: 'ভাবনার হিসাব (thought record) আর ভাবনা নতুন করে সাজানোর ধ্রুপদি ওয়ার্কবুক — এই অ্যাপের নোটের সঙ্গে দারুণ মানায়।',
  },
  {
    id: 'anxiety-phobia-workbook',
    title: 'The Anxiety and Phobia Workbook',
    author: 'Edmund J. Bourne',
    why: 'A broad, encyclopedic collection of anxiety-management and relaxation exercises to explore beyond panic-specific tools.',
    whyBn: 'প্যানিক-নির্দিষ্ট উপায়ের বাইরে ঘুরে দেখার মতো উদ্বেগ সামলানো ও শিথিলকরণের অনুশীলনের বিস্তৃত, বিশ্বকোষধর্মী সংগ্রহ।',
  },
];

/** Plain-language glossary (our own words), linked to the closest resource. */
export interface GlossaryTerm { term: string; termBn: string; meaning: string; meaningBn: string; resourceId: string; }
export const GLOSSARY: GlossaryTerm[] = [
  { term: 'Panic cycle', termBn: 'প্যানিক চক্র', meaning: 'A loop where a body sensation is read as danger, fear rises, sensations get stronger, and the danger reading feels more true.', meaningBn: 'এমন একটি চক্র যেখানে শারীরিক অনুভূতিকে বিপদ ভাবা হয়, ভয় বাড়ে, অনুভূতি আরও তীব্র হয়, আর বিপদের ধারণাটা আরও সত্যি মনে হয়।', resourceId: 'cci-panic' },
  { term: 'Grounding', termBn: 'গ্রাউন্ডিং', meaning: 'Deliberately noticing the present through your senses to steady yourself when anxiety pulls you into feared futures.', meaningBn: 'উদ্বেগ যখন ভয়ের ভবিষ্যতে টেনে নেয়, তখন ইন্দ্রিয় দিয়ে ইচ্ছা করে বর্তমান লক্ষ করে নিজেকে স্থির করা।', resourceId: 'who-stress' },
  { term: 'Exposure', termBn: 'মুখোমুখি হওয়া (এক্সপোজার)', meaning: 'Facing a feared situation gradually, in small chosen steps, so your brain learns it can cope.', meaningBn: 'ভয়ের পরিস্থিতির মুখোমুখি ধীরে ধীরে, নিজের বেছে নেওয়া ছোট ধাপে হওয়া, যাতে মস্তিষ্ক শেখে সে সামলাতে পারে।', resourceId: 'nhs-panic' },
  { term: 'Safety behaviour', termBn: 'নিরাপত্তা আচরণ', meaning: 'Something you do to prevent a feared catastrophe (always carrying water, never being alone) that quietly keeps the fear alive.', meaningBn: 'ভয়ের ঘটনা ঠেকাতে করা কাজ (সবসময় পানি সঙ্গে রাখা, কখনো একা না থাকা), যা নীরবে ভয়টাকে বাঁচিয়ে রাখে।', resourceId: 'cci-panic' },
  { term: 'Thought record', termBn: 'ভাবনার হিসাব', meaning: 'Writing down a situation, the automatic thought, evidence for and against it, and a balanced alternative.', meaningBn: 'পরিস্থিতি, হঠাৎ আসা ভাবনা, তার পক্ষে ও বিপক্ষে প্রমাণ, আর ভারসাম্যপূর্ণ বিকল্প লিখে রাখা।', resourceId: 'cci-panic' },
  { term: 'Rumination', termBn: 'বারবার ভাবা (রুমিনেশন)', meaning: 'Going over worries again and again without solving them, which keeps anxiety switched on.', meaningBn: 'সমস্যার সমাধান না করে দুশ্চিন্তা বারবার ঘুরিয়ে ভাবা, যা উদ্বেগ চালু রাখে।', resourceId: 'cci-worry' },
  { term: 'Catastrophic misinterpretation', termBn: 'ভয়ংকর ভুল ব্যাখ্যা', meaning: 'Reading an ordinary sensation (racing heart, dizziness) as a sign of disaster, which fuels panic. Worrying symptoms still need urgent care first — call 999.', meaningBn: 'সাধারণ অনুভূতিকে (বুক ধড়ফড়, মাথা ঘোরা) বিপর্যয়ের লক্ষণ ভাবা, যা প্যানিককে বাড়িয়ে তোলে। উদ্বেগজনক লক্ষণ থাকলে আগে জরুরি চিকিৎসা নিন — 999-এ কল করুন।', resourceId: 'cci-health-anxiety' },
];

/* ------------------------------------------------------------------ */
/* In-app reader documents, chapter search and MCQ rounds              */
/*                                                                     */
/* Content limits (honest): we do NOT hold full book/workbook text.    */
/* A resource document is built only from the summary / key points /   */
/* reflection above; a book document only from its recommendation; an  */
/* article document only from the abstract Europe PMC returned. The    */
/* official/original link stays available as a secondary action.       */
/* MCQ questions are generated deterministically from that same text   */
/* (recognition of a real line vs. lines from other items), so no new  */
/* medical facts are invented.                                         */
/* ------------------------------------------------------------------ */

export type ReaderKind = 'resource' | 'book' | 'article';
export type ReaderLang = 'en' | 'bn';

export interface ReaderSection {
  id: string;
  titleEn: string;
  titleBn: string;
  paragraphsEn: string[];
  /** Empty when no curated Bangla text exists for this section. */
  paragraphsBn: string[];
}

export interface McqFixedQuestion {
  questionEn: string;
  questionBn: string;
  correct: string;
  distractors: string[];
  /** Bangla correct answer / distractors, when curated text exists. */
  correctBn?: string;
  distractorsBn?: string[];
}

export interface ReaderDocument {
  id: string;
  kind: ReaderKind;
  title: string;
  subtitle: string;
  /** Bangla subtitle, when curated text exists. */
  subtitleBn?: string;
  sourceLabel: string;
  sourceUrl?: string;
  sourceChecked?: string;
  sections: ReaderSection[];
  /** Lines that really come from this document (MCQ correct answers). */
  mcqSourceEn: string[];
  mcqDistractorEn: string[];
  mcqSourceBn: string[];
  mcqDistractorBn: string[];
  mcqFixed: McqFixedQuestion[];
}

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?।]+[.!?।]+["”’)]?|[^.!?।]+$/g) ?? [clean];
  return parts.map((p) => p.trim()).filter(Boolean);
}

function splitParagraphs(text: string): string[] {
  const byBreak = text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const paragraphs: string[] = [];
  for (const block of byBreak) {
    if (block.length <= 700) {
      paragraphs.push(block);
      continue;
    }
    const sentences = splitSentences(block);
    for (let i = 0; i < sentences.length; i += 3) {
      paragraphs.push(sentences.slice(i, i + 3).join(' '));
    }
  }
  return paragraphs;
}

export function resourceToReaderDocument(r: LearningResource): ReaderDocument {
  const others = LEARNING_RESOURCES.filter((x) => x.id !== r.id);
  return {
    id: `resource:${r.id}`,
    kind: 'resource',
    title: r.title,
    subtitle: r.tagline,
    subtitleBn: r.taglineBn,
    sourceLabel: r.source,
    sourceUrl: r.sourceUrl,
    sourceChecked: r.sourceChecked,
    sections: [
      {
        id: 'overview',
        titleEn: 'Overview',
        titleBn: 'সারসংক্ষেপ',
        paragraphsEn: r.summary,
        paragraphsBn: r.summaryBn,
      },
      ...(RESOURCE_CHAPTERS[r.id] ?? []),
      {
        id: 'key-points',
        titleEn: 'Key takeaways',
        titleBn: 'মূল বিষয়গুলো',
        paragraphsEn: r.keyPoints,
        paragraphsBn: r.keyPointsBn,
      },
      {
        id: 'reflect',
        titleEn: 'A moment to reflect',
        titleBn: 'এক মুহূর্ত ভাবুন',
        paragraphsEn: [r.reflectionPrompt],
        paragraphsBn: [r.reflectionPromptBn],
      },
    ],
    mcqSourceEn: r.keyPoints,
    mcqDistractorEn: others.flatMap((x) => x.keyPoints),
    mcqSourceBn: r.keyPointsBn,
    mcqDistractorBn: others.flatMap((x) => x.keyPointsBn),
    mcqFixed: [],
  };
}

export function bookToReaderDocument(b: BookRec): ReaderDocument {
  const others = BOOK_RECS.filter((x) => x.id !== b.id);
  return {
    id: `book:${b.id}`,
    kind: 'book',
    title: b.title,
    subtitle: b.author,
    sourceLabel: b.author,
    sections: [
      {
        id: 'why',
        titleEn: 'Why we recommend it',
        titleBn: 'কেন এই বইটি সুপারিশ করছি',
        paragraphsEn: [b.why],
        paragraphsBn: [b.whyBn],
      },
      ...(BOOK_CHAPTERS[b.id] ?? []),
      {
        id: 'getting-it',
        titleEn: 'Getting the book',
        titleBn: 'বইটি পাওয়া',
        paragraphsEn: [
          'We do not host this book in the app. Borrow it from a library or buy a second-hand copy, and look for an authorized edition.',
        ],
        paragraphsBn: [
          'এই বইটি অ্যাপে রাখা নেই। লাইব্রেরি থেকে ধার নিন বা পুরনো কপি কিনুন, আর অনুমোদিত সংস্করণ খুঁজুন।',
        ],
      },
    ],
    mcqSourceEn: [],
    mcqDistractorEn: [],
    mcqSourceBn: [],
    mcqDistractorBn: [],
    mcqFixed: [
      {
        questionEn: `Who wrote “${b.title}”?`,
        questionBn: `“${b.title}” বইটি কে লিখেছেন?`,
        correct: b.author,
        distractors: others.map((x) => x.author),
      },
      {
        questionEn: `Why is “${b.title}” recommended here?`,
        questionBn: `“${b.title}” বইটি এখানে কেন সুপারিশ করা হয়েছে?`,
        correct: b.why,
        distractors: others.map((x) => x.why),
        correctBn: b.whyBn,
        distractorsBn: others.map((x) => x.whyBn),
      },
      {
        questionEn: `Which book did ${b.author} write?`,
        questionBn: `${b.author} কোন বইটি লিখেছেন?`,
        correct: b.title,
        distractors: others.map((x) => x.title),
      },
    ],
  };
}

export interface ArticleReaderInput {
  id: string;
  title: string;
  authors: string;
  journal: string;
  date: string;
  /** Full abstract as returned by Europe PMC, or null when unavailable. */
  abstract: string | null;
  summary: string | null;
  url: string;
  isPreprint: boolean;
  doi?: string | null;
  pmid?: string | null;
  integrityStatus?: 'ok' | 'corrected' | 'expression-of-concern' | 'retracted';
  missingCitation?: readonly ('authors' | 'journal' | 'year' | 'identifier')[];
}

const ABSTRACT_HEADINGS: Record<string, [string, string]> = {
  background: ['Background', 'পটভূমি'],
  introduction: ['Introduction', 'ভূমিকা'],
  objective: ['Objective', 'উদ্দেশ্য'],
  objectives: ['Objectives', 'উদ্দেশ্য'],
  aim: ['Aim', 'লক্ষ্য'],
  aims: ['Aims', 'লক্ষ্য'],
  methods: ['Methods', 'পদ্ধতি'],
  method: ['Method', 'পদ্ধতি'],
  methodology: ['Methodology', 'পদ্ধতি'],
  results: ['Results', 'ফলাফল'],
  findings: ['Findings', 'ফলাফল'],
  discussion: ['Discussion', 'আলোচনা'],
  conclusions: ['Conclusions', 'উপসংহার'],
  conclusion: ['Conclusion', 'উপসংহার'],
  limitations: ['Limitations', 'সীমাবদ্ধতা'],
};

/**
 * Splits an abstract into chapters. Structured abstracts (BACKGROUND: …
 * METHODS: … RESULTS: …) become one chapter per heading; unstructured
 * abstracts become a few numbered parts. Nothing is invented — every
 * paragraph is the abstract text Europe PMC returned.
 */
export function abstractChapters(abstract: string): ReaderSection[] {
  const headingPattern = new RegExp(
    `(?:^|\\n|\\s)(${Object.keys(ABSTRACT_HEADINGS).join('|')})\\s*[:.]\\s*`,
    'gi',
  );
  const marks: { key: string; start: number; bodyStart: number }[] = [];
  for (const m of abstract.matchAll(headingPattern)) {
    marks.push({
      key: m[1].toLowerCase(),
      start: m.index ?? 0,
      bodyStart: (m.index ?? 0) + m[0].length,
    });
  }
  if (marks.length >= 2) {
    const sections: ReaderSection[] = [];
    const preamble = abstract.slice(0, marks[0].start).trim();
    if (preamble.length > 40) {
      sections.push({
        id: 'abstract-intro',
        titleEn: 'Abstract — opening',
        titleBn: 'সারাংশ — শুরু',
        paragraphsEn: splitParagraphs(preamble),
        paragraphsBn: [],
      });
    }
    marks.forEach((mark, i) => {
      const body = abstract
        .slice(mark.bodyStart, marks[i + 1]?.start ?? abstract.length)
        .trim();
      if (!body) return;
      const [titleEn, titleBn] = ABSTRACT_HEADINGS[mark.key];
      sections.push({
        id: `abstract-${mark.key}`,
        titleEn: `Abstract — ${titleEn}`,
        titleBn: `সারাংশ — ${titleBn}`,
        paragraphsEn: splitParagraphs(body),
        paragraphsBn: [],
      });
    });
    if (sections.length >= 2) return sections;
  }
  const paragraphs = splitParagraphs(abstract);
  if (paragraphs.length <= 2) {
    return [
      {
        id: 'abstract',
        titleEn: 'Abstract',
        titleBn: 'সারাংশ',
        paragraphsEn: paragraphs,
        paragraphsBn: [],
      },
    ];
  }
  const perPart = Math.ceil(paragraphs.length / Math.min(4, paragraphs.length));
  const sections: ReaderSection[] = [];
  for (let i = 0; i < paragraphs.length; i += perPart) {
    const part = sections.length + 1;
    sections.push({
      id: `abstract-part-${part}`,
      titleEn: `Abstract — part ${part}`,
      titleBn: `সারাংশ — অংশ ${part}`,
      paragraphsEn: paragraphs.slice(i, i + perPart),
      paragraphsBn: [],
    });
  }
  return sections;
}

export function articleToReaderDocument(
  a: ArticleReaderInput,
  otherAbstracts: readonly (string | null)[] = [],
): ReaderDocument {
  const statusLineEn =
    a.integrityStatus === 'retracted'
      ? 'Retracted — do not rely on this study.'
      : a.integrityStatus === 'expression-of-concern'
        ? 'Expression of concern — check original source.'
        : a.integrityStatus === 'corrected'
          ? 'Correction published — check original source.'
          : '';
  const statusLineBn =
    a.integrityStatus === 'retracted'
      ? 'প্রত্যাহার করা হয়েছে — এই গবেষণার ওপর নির্ভর করবেন না।'
      : a.integrityStatus === 'expression-of-concern'
        ? 'উদ্বেগ প্রকাশ করা হয়েছে — মূল উৎস যাচাই করুন।'
        : a.integrityStatus === 'corrected'
          ? 'সংশোধনী প্রকাশিত হয়েছে — মূল উৎস যাচাই করুন।'
          : '';
  const missingMapEn = {
    authors: 'authors',
    journal: 'journal',
    year: 'year',
    identifier: 'DOI/PMID',
  } as const;
  const missingMapBn = {
    authors: 'লেখক',
    journal: 'জার্নাল',
    year: 'বছর',
    identifier: 'DOI/PMID',
  } as const;
  const missingEn =
    a.missingCitation && a.missingCitation.length > 0
      ? `Incomplete citation — missing: ${a.missingCitation.map((f) => missingMapEn[f]).join(', ')}.`
      : '';
  const missingBn =
    a.missingCitation && a.missingCitation.length > 0
      ? `উদ্ধৃতি অসম্পূর্ণ — নেই: ${a.missingCitation.map((f) => missingMapBn[f]).join(', ')}।`
      : '';
  const detailLines = [
    a.authors ? `Authors: ${a.authors}` : '',
    a.journal ? `Journal: ${a.journal}` : '',
    a.date ? `Published: ${a.date}` : '',
    a.doi ? `DOI: ${a.doi}` : '',
    a.pmid ? `PMID: ${a.pmid}` : '',
    a.isPreprint ? 'Preprint — not yet peer reviewed.' : '',
    statusLineEn,
    missingEn,
  ].filter(Boolean);
  const detailLinesBn = [
    a.authors ? `লেখক: ${a.authors}` : '',
    a.journal ? `জার্নাল: ${a.journal}` : '',
    a.date ? `প্রকাশিত: ${a.date}` : '',
    a.doi ? `DOI: ${a.doi}` : '',
    a.pmid ? `PMID: ${a.pmid}` : '',
    a.isPreprint ? 'প্রিপ্রিন্ট — এখনও পিয়ার রিভিউ হয়নি।' : '',
    statusLineBn,
    missingBn,
  ].filter(Boolean);
  const usable = (s: string) => s.length >= 40 && s.length <= 260;
  const otherSentences = otherAbstracts
    .filter((x): x is string => Boolean(x))
    .flatMap(splitSentences)
    .filter(usable);
  // Honest guide chapter in both languages: the app holds the abstract
  // only, not the full article. Bangla readers get a real Bangla chapter
  // (what an abstract is, how to read it, what to ask) instead of being
  // dropped straight into English with no context; the abstract chapters
  // themselves stay English until AI translation is tapped, and are
  // labelled as such. No fake Bangla abstract is invented.
  const guide: ReaderSection = {
    id: 'how-to-read',
    titleEn: 'How to read this article',
    titleBn: 'এই প্রবন্ধটি কীভাবে পড়বেন',
    paragraphsEn: [
      'This app holds the abstract only — the short summary the researchers published — not the full article. The chapters after this one are that abstract, split into parts so you can read and listen chapter by chapter.',
      'As you read, look for four things: what question the researchers asked, who took part, what they found, and what they concluded. One study is one piece of evidence, not personal medical advice.',
      'Use the AI summary or AI translation below for a plainer version, and the original article link for the full text.',
    ],
    paragraphsBn: [
      'এই অ্যাপে শুধু সারাংশ (abstract) আছে — গবেষকদের প্রকাশিত ছোট সারসংক্ষেপ — পুরো প্রবন্ধ নয়। এর পরের অধ্যায়গুলো সেই সারাংশই, অংশে ভাগ করা, যাতে অধ্যায় ধরে ধরে পড়তে ও শুনতে পারেন। সারাংশের মূল লেখা ইংরেজিতে; নিচের AI অনুবাদ দিয়ে বাংলায় পড়তে পারেন।',
      'পড়ার সময় চারটি জিনিস খুঁজুন: গবেষকরা কী প্রশ্ন করেছিলেন, কারা অংশ নিয়েছিলেন, কী পেলেন, আর কী সিদ্ধান্তে পৌঁছালেন। একটি গবেষণা প্রমাণের একটি অংশ মাত্র, ব্যক্তিগত চিকিৎসা পরামর্শ নয়।',
      'সহজ সংস্করণের জন্য নিচের AI সংক্ষেপ বা AI অনুবাদ ব্যবহার করুন, আর পুরো লেখার জন্য মূল প্রবন্ধের লিংক খুলুন।',
    ],
  };
  const abstractSections: ReaderSection[] = a.abstract
    ? abstractChapters(a.abstract)
    : [
        {
          id: 'abstract',
          titleEn: 'Abstract',
          titleBn: 'সারাংশ',
          paragraphsEn: [
            'The abstract is unavailable for this article, so there is no article text to read in the app. Use the original article link below to read it at the source.',
          ],
          paragraphsBn: [
            'এই প্রবন্ধের সারাংশ পাওয়া যায়নি, তাই অ্যাপে পড়ার মতো প্রবন্ধের লেখা নেই। নিচের মূল প্রবন্ধের লিংক দিয়ে উৎসে পড়ুন।',
          ],
        },
      ];
  return {
    id: `article:${a.id}`,
    kind: 'article',
    title: a.title,
    subtitle: [a.date, a.journal].filter(Boolean).join(' · '),
    sourceLabel: a.journal || 'Europe PMC / PubMed',
    sourceUrl: a.url,
    sections: [
      guide,
      ...abstractSections,
      ...(detailLines.length
        ? [
            {
              id: 'details',
              titleEn: 'About this article',
              titleBn: 'এই প্রবন্ধ সম্পর্কে',
              paragraphsEn: detailLines,
              paragraphsBn: detailLinesBn,
            } satisfies ReaderSection,
          ]
        : []),
    ],
    mcqSourceEn: a.abstract ? splitSentences(a.abstract).filter(usable) : [],
    mcqDistractorEn: [
      ...otherSentences,
      ...LEARNING_RESOURCES.flatMap((x) => x.keyPoints),
    ],
    mcqSourceBn: [],
    mcqDistractorBn: [],
    mcqFixed: [],
  };
}

/** Plain text of a document in one language (EN fallback per section). */
export function readerPlainText(doc: ReaderDocument, lang: ReaderLang): string {
  return doc.sections
    .map((s) => {
      const title = lang === 'bn' ? s.titleBn : s.titleEn;
      const body =
        lang === 'bn' && s.paragraphsBn.length ? s.paragraphsBn : s.paragraphsEn;
      return [title, ...body].join('\n');
    })
    .join('\n\n');
}

export function readerHasBangla(doc: ReaderDocument): boolean {
  return doc.sections.some((s) => s.paragraphsBn.length > 0);
}

export interface SectionTimeEstimate {
  words: number;
  /** Rounded minutes, minimum 1 for any non-empty section, 0 if empty. */
  readMinutes: number;
  listenMinutes: number;
}

/**
 * Honest reading/listening estimate for one chapter (#476), derived
 * from the actual text in the selected language (EN fallback when a
 * section has no Bangla). Rates are deliberately gentle for someone
 * reading during/after a panic episode, and Bangla rates are lower
 * (script + pre-generated audio pace differ from English TTS). This
 * is an estimate — UI must label it "about", never exact.
 */
export function estimateSectionTime(
  section: ReaderSection,
  lang: ReaderLang,
  playbackRate = 1,
): SectionTimeEstimate {
  const paragraphs =
    lang === 'bn' && section.paragraphsBn.length
      ? section.paragraphsBn
      : section.paragraphsEn;
  const words = paragraphs
    .join(' ')
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
  if (words === 0) return { words: 0, readMinutes: 0, listenMinutes: 0 };
  const readWpm = lang === 'bn' ? 140 : 180;
  const listenWpm = lang === 'bn' ? 120 : 150;
  const rate = playbackRate > 0 ? playbackRate : 1;
  return {
    words,
    readMinutes: Math.max(1, Math.round(words / readWpm)),
    listenMinutes: Math.max(1, Math.round(words / (listenWpm * rate))),
  };
}

/* ------------------------- chapter search ------------------------- */

/** Lowercase + strip Latin accents; Bengali script is left intact. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase();
}

export interface ReaderSearchMatch {
  sectionId: string;
  sectionTitleEn: string;
  sectionTitleBn: string;
  /** -1 when the match is in the section title. */
  paragraphIndex: number;
  lang: ReaderLang;
  snippet: string;
}

export function searchReaderDocument(
  doc: ReaderDocument,
  query: string,
): ReaderSearchMatch[] {
  const needle = normalizeForSearch(query.trim());
  if (needle.length < 2) return [];
  const matches: ReaderSearchMatch[] = [];
  const snippetOf = (text: string) => {
    const at = normalizeForSearch(text).indexOf(needle);
    if (at < 0) return text.slice(0, 140);
    const start = Math.max(0, at - 50);
    const end = Math.min(text.length, at + needle.length + 70);
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
  };
  for (const section of doc.sections) {
    const base = {
      sectionId: section.id,
      sectionTitleEn: section.titleEn,
      sectionTitleBn: section.titleBn,
    };
    if (
      normalizeForSearch(section.titleEn).includes(needle) ||
      normalizeForSearch(section.titleBn).includes(needle)
    ) {
      matches.push({
        ...base,
        paragraphIndex: -1,
        lang: normalizeForSearch(section.titleBn).includes(needle) ? 'bn' : 'en',
        snippet: `${section.titleEn} · ${section.titleBn}`,
      });
    }
    const scan = (paragraphs: string[], lang: ReaderLang) => {
      paragraphs.forEach((p, i) => {
        if (normalizeForSearch(p).includes(needle)) {
          matches.push({ ...base, paragraphIndex: i, lang, snippet: snippetOf(p) });
        }
      });
    };
    scan(section.paragraphsEn, 'en');
    scan(section.paragraphsBn, 'bn');
  }
  return matches;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/** Splits `text` into plain/highlighted segments for `query`. */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = normalizeForSearch(query.trim());
  if (needle.length < 2) return [{ text, match: false }];
  // Map each normalized character back to its original index so accent
  // stripping cannot shift highlight positions.
  let normalized = '';
  const indexMap: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const piece = normalizeForSearch(text[i]);
    for (const ch of piece) {
      normalized += ch;
      indexMap.push(i);
    }
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0; // original index
  let from = 0; // normalized index
  for (;;) {
    const at = normalized.indexOf(needle, from);
    if (at < 0) break;
    const start = indexMap[at];
    const endNorm = at + needle.length - 1;
    const end = (indexMap[endNorm] ?? start) + 1;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false });
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
    from = at + needle.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments.length ? segments : [{ text, match: false }];
}

/* ------------------------------ MCQ ------------------------------ */

export interface McqQuestion {
  id: string;
  /**
   * Stable identity that survives deterministic round regeneration (#483):
   * `fixed:<index>` for curated questions, otherwise the source line
   * itself. Never the round index, which changes every round.
   */
  sourceKey: string;
  lang: ReaderLang;
  question: string;
  options: string[];
  correctIndex: number;
  /** The real source line behind the correct answer. */
  explanation: string;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: readonly T[], seedText: string): T[] {
  let state = hashSeed(seedText) || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const sameLine = (a: string, b: string) =>
  normalizeForSearch(a.trim()) === normalizeForSearch(b.trim());

function buildQuestion(
  id: string,
  sourceKey: string,
  lang: ReaderLang,
  question: string,
  correct: string,
  distractors: readonly string[],
  seedText: string,
): McqQuestion | null {
  const unique: string[] = [];
  for (const d of seededShuffle(distractors, `${seedText}:distractors`)) {
    if (sameLine(d, correct) || unique.some((u) => sameLine(u, d))) continue;
    unique.push(d);
    if (unique.length === 3) break;
  }
  if (unique.length < 2) return null;
  const options = seededShuffle([correct, ...unique], `${seedText}:options`);
  return {
    id,
    sourceKey,
    lang,
    question,
    options,
    correctIndex: options.indexOf(correct),
    explanation: correct,
  };
}

/**
 * One small MCQ round, deterministic for (document, language, round):
 * the same round always shows the same questions in the same order, and
 * "play again" (round + 1) rotates to other lines from the same text.
 */
export function generateMcqRound(
  doc: ReaderDocument,
  options: { lang: ReaderLang; round?: number; count?: number },
): McqQuestion[] {
  const round = Math.max(0, Math.floor(options.round ?? 0));
  const count = Math.min(5, Math.max(1, Math.floor(options.count ?? 4)));
  const lang = options.lang;
  const questions: McqQuestion[] = [];

  for (const [i, fixed] of doc.mcqFixed.entries()) {
    const q = buildQuestion(
      `${doc.id}:fixed:${i}`,
      `fixed:${i}`,
      lang,
      lang === 'bn' ? fixed.questionBn : fixed.questionEn,
      lang === 'bn' && fixed.correctBn ? fixed.correctBn : fixed.correct,
      lang === 'bn' && fixed.distractorsBn ? fixed.distractorsBn : fixed.distractors,
      `${doc.id}:${lang}:${round}:fixed:${i}`,
    );
    if (q) questions.push(q);
  }

  const source = lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqSourceBn : doc.mcqSourceEn;
  const distractors =
    lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqDistractorBn : doc.mcqDistractorEn;
  const questionText =
    doc.kind === 'article'
      ? lang === 'bn'
        ? 'নিচের কোন বাক্যটি এই প্রবন্ধের সারাংশ থেকে নেওয়া?'
        : "Which statement is from this article's abstract?"
      : lang === 'bn' && doc.mcqSourceBn.length
        ? `নিচের কোনটি “${doc.title}”-এর মূল বিষয়গুলোর একটি?`
        : `Which of these is a key takeaway from “${doc.title}”?`;

  const rotated = seededShuffle(source, `${doc.id}:${lang}:${round}:source`);
  for (const [i, correct] of rotated.entries()) {
    if (questions.length >= count) break;
    const q = buildQuestion(
      `${doc.id}:${lang}:${round}:${i}`,
      correct,
      lang,
      questionText,
      correct,
      distractors,
      `${doc.id}:${lang}:${round}:${i}`,
    );
    if (q) questions.push(q);
  }
  return questions.slice(0, count);
}

/**
 * Rebuild one missed question from its stored identity (#483): document
 * id is implicit (the deck lives under the doc), `sourceKey` is either
 * `fixed:<index>` or the source line, and `lang` is the language it was
 * missed in. Returns null when the source no longer exists in this
 * document (content changed) so stale deck entries simply retire.
 * Distractors/options are deterministic for the identity, and the
 * explanation is the real source line, as in a normal round.
 */
export function generateReviewQuestion(
  doc: ReaderDocument,
  sourceKey: string,
  lang: ReaderLang,
): McqQuestion | null {
  const fixedMatch = /^fixed:(\d+)$/.exec(sourceKey);
  if (fixedMatch) {
    const i = Number(fixedMatch[1]);
    const fixed = doc.mcqFixed[i];
    if (!fixed) return null;
    return buildQuestion(
      `${doc.id}:review:fixed:${i}`,
      sourceKey,
      lang,
      lang === 'bn' ? fixed.questionBn : fixed.questionEn,
      lang === 'bn' && fixed.correctBn ? fixed.correctBn : fixed.correct,
      lang === 'bn' && fixed.distractorsBn ? fixed.distractorsBn : fixed.distractors,
      `${doc.id}:${lang}:review:fixed:${i}`,
    );
  }
  const source = lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqSourceBn : doc.mcqSourceEn;
  const correct = source.find((line) => sameLine(line, sourceKey));
  if (!correct) return null;
  const distractors =
    lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqDistractorBn : doc.mcqDistractorEn;
  const questionText =
    doc.kind === 'article'
      ? lang === 'bn'
        ? 'নিচের কোন বাক্যটি এই প্রবন্ধের সারাংশ থেকে নেওয়া?'
        : "Which statement is from this article's abstract?"
      : lang === 'bn' && doc.mcqSourceBn.length
        ? `নিচের কোনটি “${doc.title}”-এর মূল বিষয়গুলোর একটি?`
        : `Which of these is a key takeaway from “${doc.title}”?`;
  return buildQuestion(
    `${doc.id}:review:${lang}:${correct}`,
    correct,
    lang,
    questionText,
    correct,
    distractors,
    `${doc.id}:${lang}:review:${correct}`,
  );
}
