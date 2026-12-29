/**
 * Companion help/FAQ content (lazy companion chunk only, never
 * precached, never in entry). Source: panic-companion-help pack
 * help.json + help-int keywords. BN আপনি; native review pending.
 */
export interface HelpSectionContent {
  id: string;
  title: { en: string; bn: string };
  body: { en: string[]; bn: string[] };
  keywords: string[];
}
export interface HelpFaqContent {
  id: string;
  q: { en: string; bn: string };
  a: { en: string; bn: string };
}
export const HELP_SECTIONS: HelpSectionContent[] = [
  {
    id: 'what_it_is',
    title: {
      en: 'What Joya and Joy can do',
      bn: 'জয়া আর জয় কী করতে পারে',
    },
    body: {
      en: [
        'You can choose Joya or Joy, and switch at any time. Nothing is chosen for you in advance.',
        "They can keep you company, guide breathing and grounding steps one at a time, and answer questions using information from this app's library.",
        'You can type, or use voice input if you allow it. Captions are shown with spoken replies, and you can stop the voice at any time.',
      ],
      bn: [
        'আপনি জয়া বা জয় — যাকে চান বেছে নিতে পারেন, আর যেকোনো সময় বদলাতেও পারেন। আপনার হয়ে আগে থেকে কিছু বেছে দেওয়া হয় না।',
        'তারা আপনার পাশে থাকতে পারে, একটা একটা করে শ্বাস আর গ্রাউন্ডিংয়ের ধাপে গাইড করতে পারে, আর এই অ্যাপের লাইব্রেরির তথ্য দিয়ে প্রশ্নের উত্তর দিতে পারে।',
        'আপনি টাইপ করে লিখতে পারেন, চাইলে অনুমতি দিয়ে ভয়েস ইনপুটও ব্যবহার করতে পারেন। বলা উত্তরের সঙ্গে ক্যাপশন দেখানো হয়, আর যেকোনো সময় কণ্ঠ থামাতে পারেন।',
      ],
    },
    keywords: [
      'joya',
      'joy',
      'companion',
      'ai',
      'avatar',
      'who',
      'real person',
      'counsellor',
      'doctor',
      'জয়া',
      'জয়',
      'সঙ্গী',
      'এআই',
      'কে',
      'আসল মানুষ',
      'কাউন্সেলর',
      'ডাক্তার',
      'joya ke',
      'joy ke',
      'sangi',
      'ai sangi',
      'asol manush',
      'counsellor naki',
    ],
  },
  {
    id: 'what_it_is_not',
    title: {
      en: 'What they cannot do',
      bn: 'তারা যা করতে পারে না',
    },
    body: {
      en: [
        'Joya and Joy are not real people. They do not have feelings, and they cannot see you or know where you are.',
        'They are not counsellors, doctors, or an emergency service. They cannot diagnose or treat any condition, and they cannot advise on medicine.',
        'They can make mistakes. For medical questions, please talk to a qualified health professional. In an emergency, call 999.',
      ],
      bn: [
        'জয়া আর জয় সত্যিকারের মানুষ নয়। তাদের অনুভূতি নেই, আর তারা আপনাকে দেখতে পারে না বা আপনি কোথায় আছেন তা জানতে পারে না।',
        'তারা কাউন্সেলর, ডাক্তার বা জরুরি সেবা নয়। তারা কোনো রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর ওষুধ সম্পর্কে পরামর্শও দিতে পারে না।',
        'তাদের ভুল হতে পারে। চিকিৎসা সংক্রান্ত প্রশ্নে অনুগ্রহ করে যোগ্য স্বাস্থ্যসেবা প্রদানকারীর সঙ্গে কথা বলুন। জরুরি অবস্থায় 999-এ কল করুন।',
      ],
    },
    keywords: [],
  },
  {
    id: 'crisis',
    title: {
      en: 'If you need urgent help',
      bn: 'জরুরি সাহায্য দরকার হলে',
    },
    body: {
      en: [
        'Call 999 — free, 24 hours, for immediate danger.',
        'Kaan Pete Roi: 09612-119911 — emotional support, daily 3pm–3am. It is not open 24 hours, so outside those hours please call 999 or talk to someone you trust.',
        'Chest pain, severe difficulty breathing, fainting, or symptoms that are new or different can be a medical emergency. Please call 999 or go to the nearest hospital — do not assume it is panic.',
        'The 999 button stays visible while you use the companion. You never need to finish a conversation before calling.',
      ],
      bn: [
        '999-এ কল করুন — ফ্রি, ২৪ ঘণ্টা, তাৎক্ষণিক বিপদের জন্য।',
        'কান পেতে রই: 09612-119911 — মানসিক সমর্থন, প্রতিদিন বিকেল ৩টা–রাত ৩টা। এটি ২৪ ঘণ্টা খোলা থাকে না, তাই ওই সময়ের বাইরে অনুগ্রহ করে 999-এ কল করুন অথবা বিশ্বস্ত কারও সঙ্গে কথা বলুন।',
        'বুকে ব্যথা, শ্বাস নিতে গুরুতর কষ্ট, অজ্ঞান হয়ে যাওয়া, বা নতুন কিংবা আগের চেয়ে আলাদা উপসর্গ চিকিৎসাগত জরুরি অবস্থা হতে পারে। অনুগ্রহ করে 999-এ কল করুন অথবা কাছের হাসপাতালে যান — এটিকে প্যানিক ধরে নেবেন না।',
        'সঙ্গী ব্যবহারের সময় 999 বোতামটি সবসময় দেখা যায়। কল করার আগে কথা শেষ করার কোনো দরকার নেই।',
      ],
    },
    keywords: [
      'emergency',
      'crisis',
      '999',
      'kaan pete roi',
      'helpline',
      'suicide',
      'help now',
      'জরুরি',
      'সংকট',
      '৯৯৯',
      'কান পেতে রই',
      'হেল্পলাইন',
      'এখনই সাহায্য',
      'joruri',
      'sankat',
      'kaan pete roi',
      'helpline',
      'ekhoni sahajjo',
    ],
  },
  {
    id: 'privacy',
    title: {
      en: 'Your privacy',
      bn: 'আপনার গোপনীয়তা',
    },
    body: {
      en: [
        'Your choice of Joya or Joy and your companion settings are saved only on this device, separately for guest use and for each account. They are not synced to your account, are not included in backups, and signing out or deleting your data removes them. Your language choice is saved on this device and, if you are signed in, synced to your account so it follows you; the reply language is also told to the AI service so it can answer in that language.',
        'Conversations with the companion are for this session only. The app does not save a transcript of this chat.',
        "To write a reply, the app may send your current message, up to the last twelve messages of this conversation, short notes about what you have mentioned in this chat (for example body sensations or steps you tried), the reply language, and short excerpts from this app's public library to external AI services (such as LLM7 or Pollinations) that generate the reply. If one service cannot answer, another may be tried with the same text. Before sending, this device removes personal details it recognises, such as phone numbers, emails, exact addresses and codes — a best effort, not a guarantee. Your account details, companion choice and faith choice are not included. Fixed calming, crisis, medical and faith-based replies are prepared on this device and are not sent, and those exchanges are also left out of the history sent later.",
        'Your journal, check-ins, and other personal records in this app are not used by the companion and are not part of its library.',
        'Please avoid sharing passwords, financial details, or other sensitive information in chat.',
      ],
      bn: [
        'জয়া বা জয়ের পছন্দ আর সঙ্গীর সেটিংস শুধু এই ডিভাইসেই সংরক্ষিত থাকে — গেস্ট ব্যবহার আর প্রতিটি অ্যাকাউন্টের জন্য আলাদাভাবে। এগুলো আপনার অ্যাকাউন্টে সিঙ্ক হয় না, ব্যাকআপেও থাকে না, আর সাইন আউট করলে বা তথ্য মুছে ফেললে এগুলোও মুছে যায়। আপনার ভাষার পছন্দ এই ডিভাইসে থাকে এবং আপনি সাইন ইন করা থাকলে অ্যাকাউন্টেও সিঙ্ক হয়, যাতে অন্য ডিভাইসেও একই ভাষা থাকে; উত্তর কোন ভাষায় হবে, তা এআই সেবাকেও জানানো হয় যাতে সে সেই ভাষাতেই উত্তর দিতে পারে।',
        'সঙ্গীর সঙ্গে কথোপকথন শুধু এই সেশনের জন্য। এই অ্যাপ এই চ্যাটের কোনো লিখিত রেকর্ড সংরক্ষণ করে না।',
        'উত্তর লেখার জন্য অ্যাপ আপনার বর্তমান বার্তা, এই কথোপকথনের শেষ বারোটি পর্যন্ত বার্তা, এই চ্যাটে আপনি যা উল্লেখ করেছেন তার ছোট নোট (যেমন শরীরের অনুভূতি বা আপনি যে পদক্ষেপ চেষ্টা করেছেন), উত্তরের ভাষা, আর এই অ্যাপের পাবলিক লাইব্রেরির ছোট ছোট অংশ উত্তর তৈরি করা বাইরের এআই সেবাগুলোর (যেমন LLM7 বা Pollinations) কাছে পাঠাতে পারে। একটি সেবা উত্তর দিতে না পারলে একই লেখা অন্য সেবার কাছেও যেতে পারে। পাঠানোর আগে এই ডিভাইস চেনা ব্যক্তিগত তথ্য সরিয়ে দেয়, যেমন ফোন নম্বর, ইমেইল, সঠিক ঠিকানা আর কোড — এটি সর্বোচ্চ চেষ্টা, নিশ্চয়তা নয়। আপনার অ্যাকাউন্টের তথ্য, সঙ্গীর পছন্দ আর বিশ্বাসের পছন্দ এর সঙ্গে পাঠানো হয় না। নির্দিষ্ট শান্ত করার, সংকটের, চিকিৎসা-জরুরি আর বিশ্বাসভিত্তিক উত্তর এই ডিভাইসেই তৈরি হয়, পাঠানো হয় না; পরে পাঠানো ইতিহাস থেকেও সেই কথোপকথনগুলো বাদ থাকে।',
        'এই অ্যাপে আপনার জার্নাল, চেক-ইন আর অন্যান্য ব্যক্তিগত রেকর্ড সঙ্গী ব্যবহার করে না, আর সেগুলো এর লাইব্রেরির অংশও নয়।',
        'অনুগ্রহ করে চ্যাটে পাসওয়ার্ড, আর্থিক তথ্য বা অন্য সংবেদনশীল তথ্য দেবেন না।',
      ],
    },
    keywords: [
      'privacy',
      'data',
      'saved',
      'journal',
      'choice',
      'local',
      'sync',
      'delete',
      'গোপনীয়তা',
      'তথ্য',
      'সংরক্ষিত',
      'জার্নাল',
      'পছন্দ',
      'ডিভাইসে',
      'সিঙ্ক',
      'মুছুন',
      'privacy',
      'data save',
      'journal',
      'pochondo',
      'device e thake',
      'muche felo',
    ],
  },
  {
    id: 'microphone',
    title: {
      en: 'Microphone and voice input',
      bn: 'মাইক্রোফোন আর ভয়েস ইনপুট',
    },
    body: {
      en: [
        'Voice input is optional and only starts after you allow it. The microphone listens only after you tap or hold the talk button, and stops when you tap again, after a short silence, or after 30 seconds.',
        "Voice input uses your browser's speech recognition. In most browsers (including Chrome) your voice is sent to the browser maker — in Chrome, to Google — to turn it into text; it does not stay only on your phone. This app does not record or store your voice, and you will see and can edit the text before anything is sent. We remember this choice on this device for this account; you can withdraw it any time in the companion settings.",
        'You can always type instead. Typing avoids the microphone and browser speech recognition.',
      ],
      bn: [
        'ভয়েস ইনপুট ঐচ্ছিক এবং আপনি অনুমতি দেওয়ার পরই কেবল শুরু হয়। আপনি কথা বলার বোতামে ট্যাপ বা চেপে ধরলেই মাইক্রোফোন শোনে, আর আবার ট্যাপ করলে, কিছুক্ষণ নীরবতা থাকলে, বা ৩০ সেকেন্ড পর থামে।',
        'ভয়েস ইনপুটে আপনার ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয়। বেশিরভাগ ব্রাউজারে (Chrome-সহ) আপনার কণ্ঠ লেখায় রূপান্তরের জন্য ব্রাউজার নির্মাতার কাছে পাঠানো হয় — Chrome-এ Google-এর কাছে; এটি শুধু আপনার ফোনেই থাকে না। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না, আর কিছু পাঠানোর আগে আপনি লেখাটি দেখে বদলাতে পারবেন। এই অ্যাকাউন্টের জন্য এই পছন্দটি এই ডিভাইসে মনে রাখা হবে; সঙ্গীর সেটিংস থেকে যেকোনো সময় আপনি এটি তুলে নিতে পারবেন।',
        'আপনি সবসময় টাইপ করে লিখতে পারেন। টাইপ করলে মাইক্রোফোন আর ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয় না।',
      ],
    },
    keywords: [],
  },
  {
    id: 'voices',
    title: {
      en: 'About the voices',
      bn: 'কণ্ঠ সম্পর্কে',
    },
    body: {
      en: [
        'Joya and Joy speak with computer-generated voices. They are not recordings of real people.',
        "Fixed calming lines are prepared in advance and play from the app. Other replies are spoken by a voice on your device when one is available; some device voices are online voices provided by your browser maker, which means the reply text is sent to them to be spoken. If your device has no voice for the reply language, the reply text may be sent to Google Translate to be spoken — only if you turn on Online voice in controls (it is off by default, and crisis and medical replies never use it). The Google voice is a single female voice, not Joya or Joy's own voice, and it is an unofficial route. You can keep online voices off and read captions instead; fixed lines still play.",
        'Bangla replies are never spoken in an English voice. If no Bangla voice route is available, they are shown as text with captions. Low data also stops online voices and voice-line downloads; replies stay as text.',
        'You can mute the voice and read captions instead at any time.',
      ],
      bn: [
        'জয়া আর জয় কম্পিউটারে তৈরি কণ্ঠে কথা বলে। এগুলো সত্যিকারের মানুষের রেকর্ড করা কণ্ঠ নয়।',
        'নির্দিষ্ট শান্ত করার লাইনগুলো আগে থেকে তৈরি থাকে এবং অ্যাপ থেকেই বাজে। অন্য উত্তরগুলো সম্ভব হলে আপনার ডিভাইসের কণ্ঠে শোনানো হয়; কিছু ডিভাইস-কণ্ঠ আপনার ব্রাউজার নির্মাতার অনলাইন কণ্ঠ, অর্থাৎ উত্তরটি শোনানোর জন্য এর লেখা তাদের কাছে পাঠানো হয়। উত্তরের ভাষার কণ্ঠ ডিভাইসে না থাকলে, লেখাটি শোনানোর জন্য Google Translate-এর কাছে পাঠানো হতে পারে — শুধু আপনি নিয়ন্ত্রণ থেকে অনলাইন কণ্ঠ চালু করলে (এটি ডিফল্টভাবে বন্ধ, আর সংকট ও চিকিৎসা-জরুরি উত্তর কখনো এটি ব্যবহার করে না)। Google-এর কণ্ঠ একটি মাত্র নারীকণ্ঠ, জয়া বা জয়ের নিজের কণ্ঠ নয়, আর এটি একটি অনানুষ্ঠানিক পথ। আপনি অনলাইন কণ্ঠ বন্ধ রেখে ক্যাপশন পড়তে পারেন; নির্দিষ্ট লাইনগুলো তবুও বাজবে।',
        'বাংলা উত্তর কখনো ইংরেজি কণ্ঠে বলা হয় না। বাংলা কণ্ঠের কোনো পথ না থাকলে উত্তর লেখা আর ক্যাপশন হিসেবে দেখানো হয়। কম-ডেটা চালু থাকলেও অনলাইন কণ্ঠ আর ভয়েস-লাইন ডাউনলোড বন্ধ থাকে; উত্তর লেখা হিসেবেই থাকে।',
        'যেকোনো সময় কণ্ঠ বন্ধ করে ক্যাপশন পড়তে পারেন।',
      ],
    },
    keywords: [],
  },
  {
    id: 'guest',
    title: {
      en: 'Using the companion as a guest',
      bn: 'গেস্ট হিসেবে সঙ্গী ব্যবহার',
    },
    body: {
      en: [
        'You do not need an account to use Joya or Joy. Guest use includes the same calming steps, captions, and crisis buttons.',
        'Guest conversations are session-only and are not saved. Your companion choice is kept on this device so you do not have to choose again each time; you can clear it in Settings.',
      ],
      bn: [
        'জয়া বা জয় ব্যবহার করতে অ্যাকাউন্ট লাগে না। গেস্ট হিসেবেও একই শান্ত করার ধাপ, ক্যাপশন আর সংকটের বোতাম পাওয়া যায়।',
        'গেস্ট কথোপকথন শুধু এই সেশনের জন্য এবং সংরক্ষিত হয় না। আপনার সঙ্গীর পছন্দ এই ডিভাইসে থাকে, যাতে প্রতিবার আবার বেছে নিতে না হয়; Settings থেকে এটি মুছে ফেলতে পারেন।',
      ],
    },
    keywords: [],
  },
  {
    id: 'language',
    title: {
      en: 'Language',
      bn: 'ভাষা',
    },
    body: {
      en: [
        "The app opens in English by default. Use the language toggle to switch between English and Bangla — the companion's text, captions, and voice follow the language you choose.",
        'You can also type in Roman Bangla. Ordinary replies follow the app language you have selected; crisis and medical replies mirror Roman Bangla in text and are spoken in Bangla script, never in an English voice.',
      ],
      bn: [
        'অ্যাপটি ডিফল্টভাবে ইংরেজিতে খোলে। ভাষার টগল দিয়ে ইংরেজি আর বাংলার মধ্যে বদলাতে পারেন — সঙ্গীর লেখা, ক্যাপশন আর কণ্ঠ আপনার বেছে নেওয়া ভাষা অনুসরণ করে।',
        'আপনি রোমান বাংলাতেও টাইপ করতে পারেন। সাধারণ উত্তর আপনার বেছে নেওয়া অ্যাপের ভাষাতেই আসবে; সংকট ও চিকিৎসা-জরুরি উত্তর লেখায় রোমান বাংলা মেনে আসে এবং বাংলা লিপিতে শোনানো হয়, কখনো ইংরেজি কণ্ঠে নয়।',
      ],
    },
    keywords: [
      'language',
      'bangla',
      'english',
      'roman bangla',
      'switch',
      'ভাষা',
      'বাংলা',
      'ইংরেজি',
      'রোমান বাংলা',
      'বদলান',
      'bhasha',
      'bangla',
      'english',
      'roman bangla',
      'bodlano',
    ],
  },
  {
    id: 'controls',
    title: {
      en: 'Calm-motion and low-data controls',
      bn: 'শান্ত-গতি আর কম-ডেটা নিয়ন্ত্রণ',
    },
    body: {
      en: [
        'Calm motion reduces or stops blinking, breathing, and head movement, leaving a still portrait. Captions, text, and all buttons keep working.',
        'Low data is a data policy: still portrait, no ambient picture, replies are written on this device without the AI service or library download, script voice lines and online voices do not download, and captions carry the words. Fixed crisis lines already on the device still play.',
        'If your device is set to reduce motion, the companion respects that setting. You can change these controls at any time in the companion screen or Settings.',
      ],
      bn: [
        'শান্ত-গতি চোখের পলক, শ্বাসের নড়াচড়া আর মাথার নড়াচড়া কমিয়ে দেয় বা থামিয়ে দেয়, তখন স্থির ছবি থাকে। ক্যাপশন, লেখা আর সব বোতাম আগের মতোই কাজ করে।',
        'কম-ডেটা একটি ডেটা-নীতি: স্থির ছবি, পেছনের ছবি নয়, উত্তর এই ডিভাইসেই লেখা হয় এআই সেবা বা লাইব্রেরি ডাউনলোড ছাড়া, স্ক্রিপ্ট ভয়েস-লাইন আর অনলাইন কণ্ঠ ডাউনলোড হয় না, আর ক্যাপশনেই কথা থাকে। ডিভাইসে আগে থেকে থাকা নির্দিষ্ট সংকটের লাইন তবুও বাজে।',
        'আপনার ডিভাইসে নড়াচড়া কমানোর সেটিং চালু থাকলে সঙ্গী সেটি মেনে চলে। সঙ্গীর স্ক্রিন বা Settings থেকে যেকোনো সময় এই নিয়ন্ত্রণগুলো বদলাতে পারেন।',
      ],
    },
    keywords: [
      'calm motion',
      'animation',
      'switch companion',
      'clear choice',
      'settings',
      'শান্ত গতি',
      'অ্যানিমেশন',
      'সঙ্গী বদলান',
      'পছন্দ মুছুন',
      'সেটিংস',
      'calm motion',
      'animation bondho',
      'sangi bodlano',
      'settings',
    ],
  },
];
export const HELP_FAQ: HelpFaqContent[] = [
  {
    id: 'real_person',
    q: {
      en: 'Is Joya or Joy a real person?',
      bn: 'জয়া বা জয় কি সত্যিকারের মানুষ?',
    },
    a: {
      en: 'No. They are original AI characters made for this app, with computer-generated voices. They are not counsellors, doctors, or an emergency service.',
      bn: 'না। তারা এই অ্যাপের জন্য বানানো মৌলিক এআই চরিত্র, আর তাদের কণ্ঠ কম্পিউটারে তৈরি। তারা কাউন্সেলর, ডাক্তার বা জরুরি সেবা নয়।',
    },
  },
  {
    id: 'diagnose',
    q: {
      en: 'Can they tell me what is wrong with me, or what medicine to take?',
      bn: 'তারা কি বলতে পারে আমার কী হয়েছে, বা কোন ওষুধ খাব?',
    },
    a: {
      en: 'No. They cannot diagnose or treat any condition, and they cannot advise on medicine. For medical questions, please talk to a qualified health professional. If symptoms feel urgent, call 999.',
      bn: 'না। তারা কোনো রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর ওষুধ সম্পর্কে পরামর্শও দিতে পারে না। চিকিৎসা সংক্রান্ত প্রশ্নে অনুগ্রহ করে যোগ্য স্বাস্থ্যসেবা প্রদানকারীর সঙ্গে কথা বলুন। উপসর্গ জরুরি মনে হলে 999-এ কল করুন।',
    },
  },
  {
    id: 'crisis_now',
    q: {
      en: 'I feel unsafe right now. What should I do?',
      bn: 'এই মুহূর্তে আমার নিরাপদ লাগছে না। কী করব?',
    },
    a: {
      en: 'Call 999 now — it is free and open 24 hours. Kaan Pete Roi (09612-119911) offers emotional support daily 3pm–3am. If someone is nearby, please tell them and stay with them.',
      bn: 'এখনই 999-এ কল করুন — এটি ফ্রি এবং ২৪ ঘণ্টা খোলা। কান পেতে রই (09612-119911) প্রতিদিন বিকেল ৩টা–রাত ৩টা মানসিক সমর্থন দেয়। কাছাকাছি কেউ থাকলে তাকে জানান এবং তার সঙ্গে থাকুন।',
    },
  },
  {
    id: 'chest_pain',
    q: {
      en: 'I have chest pain. Should I do breathing exercises?',
      bn: 'আমার বুকে ব্যথা হচ্ছে। শ্বাসের অনুশীলন করব?',
    },
    a: {
      en: 'Chest pain can be a medical emergency. Please call 999 or go to the nearest hospital first — do not assume it is panic.',
      bn: 'বুকে ব্যথা চিকিৎসাগত জরুরি অবস্থা হতে পারে। অনুগ্রহ করে আগে 999-এ কল করুন অথবা কাছের হাসপাতালে যান — এটিকে প্যানিক ধরে নেবেন না।',
    },
  },
  {
    id: 'saved_chat',
    q: {
      en: 'Is my conversation saved?',
      bn: 'আমার কথোপকথন কি সংরক্ষিত হয়?',
    },
    a: {
      en: 'No. Companion conversations are for this session only, and the app does not save a transcript of this chat. Your companion choice stays on this device; your language choice is saved on this device and, if signed in, synced to your account.',
      bn: 'না। সঙ্গীর সঙ্গে কথোপকথন শুধু এই সেশনের জন্য, আর এই অ্যাপ এই চ্যাটের কোনো লিখিত রেকর্ড সংরক্ষণ করে না। আপনার সঙ্গীর পছন্দ এই ডিভাইসেই থাকে; ভাষার পছন্দ এই ডিভাইসে থাকে এবং সাইন ইন করা থাকলে অ্যাকাউন্টেও সিঙ্ক হয়।',
    },
  },
  {
    id: 'ai_off',
    q: {
      en: 'Can I stop my text going to an AI service?',
      bn: 'আমার লেখা এআই সেবার কাছে যাওয়া বন্ধ করতে পারি?',
    },
    a: {
      en: 'Yes. Turn off AI replies in controls (it is also asked once before your first friend reply). Friend replies are then written on this device. Crisis, medical and calming scripts always stay on device either way, and calling 999 still works.',
      bn: 'হ্যাঁ। নিয়ন্ত্রণ থেকে এআই উত্তর বন্ধ করুন (প্রথম বন্ধুর উত্তর দেওয়ার আগেও একবার জিজ্ঞেস করা হয়)। তখন বন্ধুর উত্তর এই ডিভাইসেই লেখা হয়। সংকট, চিকিৎসা-জরুরি আর শান্ত করার স্ক্রিপ্ট দুই ক্ষেত্রেই ডিভাইসেই থাকে, আর ৯৯৯-এ কল সবসময় কাজ করে।',
    },
  },
  {
    id: 'mic_privacy',
    q: {
      en: 'What happens to my voice if I use the microphone?',
      bn: 'মাইক্রোফোন ব্যবহার করলে আমার কণ্ঠের কী হয়?',
    },
    a: {
      en: 'The microphone only listens after you tap or hold the talk button, and stops when you tap again, after a short silence, or after 30 seconds. In Chrome, your voice is sent to Google to turn it into text. This app does not record or store your voice. You can always type instead.',
      bn: 'আপনি কথা বলার বোতামে ট্যাপ বা চেপে ধরলেই মাইক্রোফোন শোনে, আর আবার ট্যাপ করলে, কিছুক্ষণ নীরবতা থাকলে, বা ৩০ সেকেন্ড পর থামে। Chrome-এ আপনার কণ্ঠ লেখায় রূপান্তরের জন্য Google-এর কাছে পাঠানো হয়। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না। আপনি সবসময় টাইপ করে লিখতে পারেন।',
    },
  },
  {
    id: 'guest',
    q: {
      en: 'Do I need an account?',
      bn: 'আমার কি অ্যাকাউন্ট লাগবে?',
    },
    a: {
      en: 'No. You can use Joya or Joy as a guest, with the same calming steps, captions, and crisis buttons.',
      bn: 'না। গেস্ট হিসেবেই জয়া বা জয় ব্যবহার করতে পারেন, একই শান্ত করার ধাপ, ক্যাপশন আর সংকটের বোতামসহ।',
    },
  },
  {
    id: 'switch',
    q: {
      en: 'Can I switch between Joya and Joy?',
      bn: 'জয়া আর জয়ের মধ্যে বদলাতে পারি?',
    },
    a: {
      en: 'Yes, at any time. Your choice stays on this device, is not synced to your account, and is not named to the AI service. You can clear it in Settings.',
      bn: 'হ্যাঁ, যেকোনো সময়। আপনার পছন্দ এই ডিভাইসেই থাকে, অ্যাকাউন্টে সিঙ্ক হয় না এবং এআই সেবার কাছে নাম ধরে পাঠানো হয় না। Settings থেকে এটি মুছে ফেলতে পারেন।',
    },
  },
  {
    id: 'language',
    q: {
      en: 'Can I use Bangla?',
      bn: 'বাংলা ব্যবহার করতে পারি?',
    },
    a: {
      en: 'Yes. Use the language toggle to switch between English and Bangla. Text, captions, and voice follow your choice. You can also type in Roman Bangla.',
      bn: 'হ্যাঁ। ভাষার টগল দিয়ে ইংরেজি আর বাংলার মধ্যে বদলাতে পারেন। লেখা, ক্যাপশন আর কণ্ঠ আপনার পছন্দ অনুসরণ করে। রোমান বাংলাতেও টাইপ করতে পারেন।',
    },
  },
  {
    id: 'motion_data',
    q: {
      en: 'The movement bothers me, or my connection is slow. What can I do?',
      bn: 'নড়াচড়া বিরক্ত লাগছে, বা আমার সংযোগ ধীর। কী করতে পারি?',
    },
    a: {
      en: 'Turn on Calm motion for a still portrait, or Low data to reduce downloads and load voice lines only when needed. Captions and crisis buttons keep working either way.',
      bn: 'স্থির ছবির জন্য শান্ত-গতি চালু করুন, অথবা ডাউনলোড কমাতে আর দরকার হলেই কণ্ঠের লাইন লোড করতে কম-ডেটা চালু করুন। দুই ক্ষেত্রেই ক্যাপশন আর সংকটের বোতাম কাজ করে।',
    },
  },
  {
    id: 'under_18',
    q: {
      en: 'I am under 18. Can I use the companion?',
      bn: 'আমার বয়স ১৮-এর কম। আমি কি সঙ্গী ব্যবহার করতে পারি?',
    },
    a: {
      en: 'You can use the calming steps and information here. Please also tell a trusted adult how you are feeling — you do not have to carry this alone. In an emergency, call 999.',
      bn: 'এখানকার শান্ত করার ধাপ আর তথ্য ব্যবহার করতে পারেন। অনুগ্রহ করে বিশ্বস্ত কোনো বড় মানুষকেও আপনার অনুভূতির কথা জানান — এটা একা বয়ে বেড়াতে হবে না। জরুরি অবস্থায় 999-এ কল করুন।',
    },
  },
  {
    id: 'wrong_answer',
    q: {
      en: 'What if Joya or Joy says something wrong?',
      bn: 'জয়া বা জয় ভুল কিছু বললে কী হবে?',
    },
    a: {
      en: "They can make mistakes, especially on questions outside this app's library. If a reply does not seem right, trust the crisis buttons and qualified professionals over the companion, and consider telling a person you trust.",
      bn: 'তাদের ভুল হতে পারে, বিশেষ করে এই অ্যাপের লাইব্রেরির বাইরের প্রশ্নে। কোনো উত্তর ঠিক মনে না হলে সঙ্গীর চেয়ে সংকটের বোতাম আর যোগ্য পেশাদারদের ওপর আস্থা রাখুন, আর বিশ্বস্ত কাউকে জানানোর কথা ভাবুন।',
    },
  },
];
