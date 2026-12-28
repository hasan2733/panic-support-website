/**
 * The 10 calming techniques shown in the Practice studio.
 * Each has filterable category, a suggested duration and step-by-step guidance.
 * These are standard, well-established anxiety-management techniques.
 */

export type TechniqueCategory =
  | 'breathing'
  | 'grounding'
  | 'muscle'
  | 'mindfulness'
  | 'cbt';

export interface Technique {
  id: string;
  name: string;
  nameBn: string;
  category: TechniqueCategory;
  minutes: number;
  short: string;
  shortBn: string;
  steps: string[];
  stepsBn: string[];
}

export const TECHNIQUE_CATEGORIES: { id: TechniqueCategory | 'all'; label: string; labelBn: string }[] = [
  { id: 'all', label: 'All', labelBn: 'সব' },
  { id: 'breathing', label: 'Breathing', labelBn: 'শ্বাস-প্রশ্বাস' },
  { id: 'grounding', label: 'Grounding', labelBn: 'গ্রাউন্ডিং' },
  { id: 'muscle', label: 'Muscle relaxation', labelBn: 'পেশি শিথিলকরণ' },
  { id: 'mindfulness', label: 'Mindfulness', labelBn: 'মননশীলতা' },
  { id: 'cbt', label: 'CBT skills', labelBn: 'CBT দক্ষতা' },
];

export const TECHNIQUES: Technique[] = [
  {
    id: 'calm-breath-46',
    name: 'Calm 4–6 breathing',
    nameBn: 'শান্ত 4–6 শ্বাস',
    category: 'breathing',
    minutes: 5,
    short: 'Slow breathing with a longer out-breath to settle the body.',
    shortBn: 'শরীরকে স্থির করতে ধীর শ্বাস, যেখানে শ্বাস ছাড়া একটু দীর্ঘ।',
    steps: [
      'Sit comfortably and let your shoulders drop.',
      'Breathe in gently through your nose for 4 counts.',
      'Breathe out slowly through your mouth for 6 counts.',
      'Do not force the breath — keep it easy and natural.',
      'Continue for a few minutes, letting each out-breath soften your body.',
    ],
    stepsBn: [
      'আরাম করে বসুন এবং কাঁধ দুটো ঢিলে ছেড়ে দিন।',
      'নাক দিয়ে আস্তে করে 4 পর্যন্ত গুনতে গুনতে শ্বাস নিন।',
      'মুখ দিয়ে ধীরে ধীরে 6 পর্যন্ত গুনতে গুনতে শ্বাস ছাড়ুন।',
      'শ্বাসে জোর দেবেন না — সহজ ও স্বাভাবিক রাখুন।',
      'কয়েক মিনিট এভাবে চালিয়ে যান, প্রতিটি শ্বাস ছাড়ার সঙ্গে শরীরকে একটু নরম হতে দিন।',
    ],
  },
  {
    id: 'box-breathing',
    name: 'Box breathing',
    nameBn: 'বক্স শ্বাস-প্রশ্বাস',
    category: 'breathing',
    minutes: 5,
    short: 'Equal-count breathing to steady attention. Skip if breath focus bothers you.',
    shortBn: 'মনোযোগ স্থির রাখতে সমান গণনার শ্বাস। শ্বাসে মনোযোগ দিলে অস্বস্তি হলে এটি বাদ দিন।',
    steps: [
      'Breathe in through your nose for 4 counts.',
      'Hold gently for 4 counts (skip the hold if it feels uncomfortable).',
      'Breathe out through your mouth for 4 counts.',
      'Rest for 4 counts before the next breath.',
      'Repeat the box for several rounds.',
    ],
    stepsBn: [
      'নাক দিয়ে 4 পর্যন্ত গুনতে গুনতে শ্বাস নিন।',
      'আস্তে করে 4 পর্যন্ত গুনে শ্বাস ধরে রাখুন (অস্বস্তি লাগলে ধরে রাখা বাদ দিন)।',
      'মুখ দিয়ে 4 পর্যন্ত গুনতে গুনতে শ্বাস ছাড়ুন।',
      'পরের শ্বাসের আগে 4 পর্যন্ত গুনে বিশ্রাম নিন।',
      'কয়েকবার এভাবে এই চক্রটি পুনরাবৃত্তি করুন।',
    ],
  },
  {
    id: 'five-senses',
    name: '5-4-3-2-1 grounding',
    nameBn: '5-4-3-2-1 গ্রাউন্ডিং',
    category: 'grounding',
    minutes: 5,
    short: 'Anchor attention in the present moment using your five senses.',
    shortBn: 'পাঁচটি ইন্দ্রিয় ব্যবহার করে মনোযোগ বর্তমান মুহূর্তে ফিরিয়ে আনুন।',
    steps: [
      'Name 5 things you can see around you.',
      'Notice 4 things you can feel (texture, temperature, pressure).',
      'Listen for 3 things you can hear.',
      'Notice 2 things you can smell.',
      'Name 1 thing you can taste.',
    ],
    stepsBn: [
      'আপনার চারপাশে দেখতে পাচ্ছেন এমন 5টি জিনিসের নাম বলুন।',
      'অনুভব করতে পারছেন এমন 4টি জিনিস খেয়াল করুন (স্পর্শ, তাপমাত্রা, চাপ)।',
      'শুনতে পাচ্ছেন এমন 3টি শব্দে মন দিন।',
      'গন্ধ পাচ্ছেন এমন 2টি জিনিস খেয়াল করুন।',
      'স্বাদ পাচ্ছেন এমন 1টি জিনিসের নাম বলুন।',
    ],
  },
  {
    id: 'cold-water',
    name: 'Cold water reset',
    nameBn: 'ঠান্ডা পানি দিয়ে রিসেট',
    category: 'grounding',
    minutes: 2,
    short: 'Cold on the face can help slow a racing stress response.',
    shortBn: 'মুখে ঠান্ডা লাগলে দ্রুত চলা মানসিক চাপের প্রতিক্রিয়া ধীর হতে সাহায্য করতে পারে।',
    steps: [
      'Splash cold water on your face, or hold a cold cloth to your cheeks.',
      'Alternatively, hold something cold (a chilled bottle) in your hands.',
      'Breathe normally while you do this — no need to change your breath.',
      'Notice the sensation and how your body responds over a minute or two.',
    ],
    stepsBn: [
      'মুখে ঠান্ডা পানি ছিটিয়ে দিন, অথবা গালে ঠান্ডা কাপড় ধরে রাখুন।',
      'অথবা হাতে ঠান্ডা কিছু ধরে রাখুন (যেমন ঠান্ডা বোতল)।',
      'এটি করার সময় স্বাভাবিকভাবে শ্বাস নিন — শ্বাস বদলানোর দরকার নেই।',
      'অনুভূতিটা খেয়াল করুন এবং এক-দুই মিনিটে শরীর কীভাবে সাড়া দেয় তা লক্ষ করুন।',
    ],
  },
  {
    id: 'pmr',
    name: 'Progressive muscle relaxation',
    nameBn: 'ধাপে ধাপে পেশি শিথিলকরণ',
    category: 'muscle',
    minutes: 10,
    short: 'Tense and release each muscle group to teach the body what calm feels like.',
    shortBn: 'প্রতিটি পেশির দল টানটান করে ছেড়ে দিয়ে শরীরকে শান্ত অনুভূতি চিনতে শেখান।',
    steps: [
      'Start with your hands: make tight fists for 5 seconds, then release.',
      'Move to arms, shoulders, face, neck, chest, stomach, legs, and feet.',
      'Tense each group for about 5 seconds, then let go completely.',
      'Notice the contrast between tension and relaxation each time.',
      'Finish by tensing the whole body once, then releasing with a sigh.',
    ],
    stepsBn: [
      'হাত দিয়ে শুরু করুন: 5 সেকেন্ড মুষ্টি শক্ত করে ধরুন, তারপর ছেড়ে দিন।',
      'এরপর বাহু, কাঁধ, মুখ, ঘাড়, বুক, পেট, পা ও পায়ের পাতায় যান।',
      'প্রতিটি দল প্রায় 5 সেকেন্ড টানটান রাখুন, তারপর পুরোপুরি ছেড়ে দিন।',
      'প্রতিবার টানটান ভাব ও শিথিলতার পার্থক্য খেয়াল করুন।',
      'শেষে একবার পুরো শরীর টানটান করুন, তারপর দীর্ঘশ্বাস ফেলে ছেড়ে দিন।',
    ],
  },
  {
    id: 'shoulder-drop',
    name: 'Shoulder drop & jaw release',
    nameBn: 'কাঁধ নামানো ও চোয়াল শিথিল করা',
    category: 'muscle',
    minutes: 3,
    short: 'A quick release for the two places stress hides most.',
    shortBn: 'যে দুই জায়গায় মানসিক চাপ সবচেয়ে বেশি জমে, সেখানে দ্রুত শিথিলতা আনার উপায়।',
    steps: [
      'Lift your shoulders to your ears, hold 5 seconds, then drop them.',
      'Repeat twice, letting them fall a little lower each time.',
      'Unclench your jaw; let your tongue rest softly off the roof of your mouth.',
      'Smooth your forehead and soften the muscles around your eyes.',
      'Take three easy breaths and notice the difference.',
    ],
    stepsBn: [
      'কাঁধ দুটো কানের দিকে তুলুন, 5 সেকেন্ড ধরে রাখুন, তারপর নামিয়ে দিন।',
      'আরও দুইবার করুন, প্রতিবার কাঁধ আরেকটু নিচে নামতে দিন।',
      'চোয়াল ঢিলে করুন; জিহ্বাকে মুখের তালু থেকে আলতো করে সরিয়ে বিশ্রামে রাখুন।',
      'কপাল মসৃণ করুন এবং চোখের চারপাশের পেশি নরম করুন।',
      'সহজভাবে তিনবার শ্বাস নিন এবং পার্থক্যটা খেয়াল করুন।',
    ],
  },
  {
    id: 'body-scan',
    name: 'Gentle body scan',
    nameBn: 'মৃদু বডি স্ক্যান',
    category: 'mindfulness',
    minutes: 8,
    short: 'Move kind attention slowly through the body, without fixing anything.',
    shortBn: 'কিছু ঠিক করার চেষ্টা না করে, স্নেহভরা মনোযোগ ধীরে ধীরে পুরো শরীরে ঘোরান।',
    steps: [
      'Close your eyes or soften your gaze.',
      'Bring attention to your feet. Just notice sensations there.',
      'Move slowly upward: legs, belly, chest, hands, shoulders, face.',
      'Wherever you find tension, breathe into that area and let it soften.',
      'There is nothing to fix — observing is the whole practice.',
    ],
    stepsBn: [
      'চোখ বন্ধ করুন অথবা দৃষ্টি নরম করুন।',
      'পায়ের পাতায় মনোযোগ দিন। সেখানকার অনুভূতিগুলো শুধু খেয়াল করুন।',
      'ধীরে ধীরে উপরের দিকে যান: পা, পেট, বুক, হাত, কাঁধ, মুখ।',
      'যেখানেই টানটান ভাব পাবেন, সেই জায়গায় শ্বাস পাঠানোর মতো করে মন দিন এবং নরম হতে দিন।',
      'ঠিক করার কিছু নেই — পর্যবেক্ষণ করাই পুরো অনুশীলন।',
    ],
  },
  {
    id: 'thought-labeling',
    name: 'Thought labeling',
    nameBn: 'চিন্তাকে নাম দেওয়া',
    category: 'mindfulness',
    minutes: 5,
    short: 'Create distance from scary thoughts by naming them as events.',
    shortBn: 'ভয়ের চিন্তাগুলোকে ঘটনা হিসেবে নাম দিয়ে সেগুলো থেকে দূরত্ব তৈরি করুন।',
    steps: [
      'When a frightening thought appears, silently say: "I notice I am having the thought that…"',
      'Label the kind of thought: "that is a worry thought" or "that is a what-if thought".',
      'Thoughts are mental events, not facts and not orders.',
      'Return attention to what you were doing, without arguing with the thought.',
    ],
    stepsBn: [
      'ভয়ংকর কোনো চিন্তা এলে মনে মনে বলুন: "আমি খেয়াল করছি, আমার মনে এই চিন্তাটা আসছে যে…"',
      'চিন্তাটার ধরন নাম দিন: "এটা একটা দুশ্চিন্তার চিন্তা" অথবা "এটা একটা \'যদি এমন হয়\' ধরনের চিন্তা"।',
      'চিন্তা হলো মনের ঘটনা — সত্য নয়, নির্দেশও নয়।',
      'চিন্তার সঙ্গে তর্ক না করে, যা করছিলেন সেখানে মনোযোগ ফিরিয়ে আনুন।',
    ],
  },
  {
    id: 'self-compassion',
    name: 'Self-compassion pause',
    nameBn: 'নিজের প্রতি মমতার বিরতি',
    category: 'mindfulness',
    minutes: 4,
    short: 'Respond to yourself the way you would to a frightened friend.',
    shortBn: 'ভয় পাওয়া বন্ধুর সঙ্গে যেমন আচরণ করতেন, নিজের সঙ্গেও তেমন করুন।',
    steps: [
      'Place a hand on your chest or somewhere soothing.',
      'Acknowledge: "This is a moment of suffering. Suffering is part of life."',
      'Offer yourself kindness: "May I be kind to myself right now."',
      'Ask: "What do I need in this moment?" and honor the answer if you can.',
    ],
    stepsBn: [
      'বুকে অথবা আরাম লাগে এমন জায়গায় একটা হাত রাখুন।',
      'স্বীকার করুন: "এটা কষ্টের একটা মুহূর্ত। কষ্ট জীবনেরই অংশ।"',
      'নিজেকে মমতা দিন: "এই মুহূর্তে আমি যেন নিজের প্রতি সদয় হতে পারি।"',
      'জিজ্ঞেস করুন: "এই মুহূর্তে আমার কী দরকার?" এবং সম্ভব হলে উত্তরটাকে সম্মান করুন।',
    ],
  },
  {
    id: 'worry-time',
    name: 'Scheduled worry time',
    nameBn: 'নির্ধারিত দুশ্চিন্তার সময়',
    category: 'cbt',
    minutes: 10,
    short: 'Contain rumination by giving worry a fixed daily appointment.',
    shortBn: 'দুশ্চিন্তাকে প্রতিদিনের নির্দিষ্ট সময় দিয়ে বারবার একই চিন্তা ঘোরানো সীমিত রাখুন।',
    steps: [
      'Choose a 10–15 minute "worry time" earlier in the day (not before bed).',
      'When worries pop up outside that time, note them down and postpone.',
      'During worry time, work through the list in Notes.',
      'Worries without a solution get parked for tomorrow\'s session.',
    ],
    stepsBn: [
      'দিনের আগের দিকে 10–15 মিনিটের একটা "দুশ্চিন্তার সময়" ঠিক করুন (ঘুমানোর আগে নয়)।',
      'সেই সময়ের বাইরে দুশ্চিন্তা এলে লিখে রাখুন এবং পরে দেখার জন্য রেখে দিন।',
      'দুশ্চিন্তার সময়ে নোটসের তালিকাটা ধরে ধরে দেখুন।',
      'যে দুশ্চিন্তার সমাধান নেই, সেগুলো আগামীকালের সময়ের জন্য রেখে দিন।',
    ],
  },
];
