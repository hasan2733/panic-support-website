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
  "id": "what_it_is",
  "title": {
   "en": "What Joya and Joy can do",
   "bn": "জয়া আর জয় কী করতে পারে"
  },
  "body": {
   "en": [
    "You can choose Joya or Joy, and switch at any time. Nothing is chosen for you in advance.",
    "They can keep you company, guide breathing and grounding steps one at a time, and answer questions using information from this app's library.",
    "You can type, or use voice input if you allow it. Captions are shown with spoken replies, and you can stop the voice at any time."
   ],
   "bn": [
    "আপনি জয়া বা জয় — যাকে চান বেছে নিতে পারেন, আর যেকোনো সময় বদলাতেও পারেন। আপনার হয়ে আগে থেকে কিছু বেছে দেওয়া হয় না।",
    "তারা আপনার পাশে থাকতে পারে, একটা একটা করে শ্বাস আর গ্রাউন্ডিংয়ের ধাপে গাইড করতে পারে, আর এই অ্যাপের লাইব্রেরির তথ্য দিয়ে প্রশ্নের উত্তর দিতে পারে।",
    "আপনি টাইপ করে লিখতে পারেন, চাইলে অনুমতি দিয়ে ভয়েস ইনপুটও ব্যবহার করতে পারেন। বলা উত্তরের সঙ্গে ক্যাপশন দেখানো হয়, আর যেকোনো সময় কণ্ঠ থামাতে পারেন।"
   ]
  },
  "keywords": [
   "joya",
   "joy",
   "companion",
   "ai",
   "avatar",
   "who",
   "real person",
   "counsellor",
   "doctor",
   "জয়া",
   "জয়",
   "সঙ্গী",
   "এআই",
   "কে",
   "আসল মানুষ",
   "কাউন্সেলর",
   "ডাক্তার",
   "joya ke",
   "joy ke",
   "sangi",
   "ai sangi",
   "asol manush",
   "counsellor naki"
  ]
 },
 {
  "id": "what_it_is_not",
  "title": {
   "en": "What they cannot do",
   "bn": "তারা যা করতে পারে না"
  },
  "body": {
   "en": [
    "Joya and Joy are not real people. They do not have feelings, and they cannot see you or know where you are.",
    "They are not counsellors, doctors, or an emergency service. They cannot diagnose or treat any condition, and they cannot advise on medicine.",
    "They can make mistakes. For medical questions, please talk to a qualified health professional. In an emergency, call 999."
   ],
   "bn": [
    "জয়া আর জয় সত্যিকারের মানুষ নয়। তাদের অনুভূতি নেই, আর তারা আপনাকে দেখতে পারে না বা আপনি কোথায় আছেন তা জানতে পারে না।",
    "তারা কাউন্সেলর, ডাক্তার বা জরুরি সেবা নয়। তারা কোনো রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর ওষুধ সম্পর্কে পরামর্শও দিতে পারে না।",
    "তাদের ভুল হতে পারে। চিকিৎসা সংক্রান্ত প্রশ্নে অনুগ্রহ করে যোগ্য স্বাস্থ্যসেবা প্রদানকারীর সঙ্গে কথা বলুন। জরুরি অবস্থায় 999-এ কল করুন।"
   ]
  },
  "keywords": []
 },
 {
  "id": "crisis",
  "title": {
   "en": "If you need urgent help",
   "bn": "জরুরি সাহায্য দরকার হলে"
  },
  "body": {
   "en": [
    "Call 999 — free, 24 hours, for immediate danger.",
    "Kaan Pete Roi: 09612-119911 — emotional support, daily 3pm–3am. It is not open 24 hours, so outside those hours please call 999 or talk to someone you trust.",
    "Chest pain, severe difficulty breathing, fainting, or symptoms that are new or different can be a medical emergency. Please call 999 or go to the nearest hospital — do not assume it is panic.",
    "The 999 button stays visible while you use the companion. You never need to finish a conversation before calling."
   ],
   "bn": [
    "999-এ কল করুন — ফ্রি, ২৪ ঘণ্টা, তাৎক্ষণিক বিপদের জন্য।",
    "কান পেতে রই: 09612-119911 — মানসিক সমর্থন, প্রতিদিন বিকেল ৩টা–রাত ৩টা। এটি ২৪ ঘণ্টা খোলা থাকে না, তাই ওই সময়ের বাইরে অনুগ্রহ করে 999-এ কল করুন অথবা বিশ্বস্ত কারও সঙ্গে কথা বলুন।",
    "বুকে ব্যথা, শ্বাস নিতে গুরুতর কষ্ট, অজ্ঞান হয়ে যাওয়া, বা নতুন কিংবা আগের চেয়ে আলাদা উপসর্গ চিকিৎসাগত জরুরি অবস্থা হতে পারে। অনুগ্রহ করে 999-এ কল করুন অথবা কাছের হাসপাতালে যান — এটিকে প্যানিক ধরে নেবেন না।",
    "সঙ্গী ব্যবহারের সময় 999 বোতামটি সবসময় দেখা যায়। কল করার আগে কথা শেষ করার কোনো দরকার নেই।"
   ]
  },
  "keywords": [
   "emergency",
   "crisis",
   "999",
   "kaan pete roi",
   "helpline",
   "suicide",
   "help now",
   "জরুরি",
   "সংকট",
   "৯৯৯",
   "কান পেতে রই",
   "হেল্পলাইন",
   "এখনই সাহায্য",
   "joruri",
   "sankat",
   "kaan pete roi",
   "helpline",
   "ekhoni sahajjo"
  ]
 },
 {
  "id": "privacy",
  "title": {
   "en": "Your privacy",
   "bn": "আপনার গোপনীয়তা"
  },
  "body": {
   "en": [
    "Your choice of Joya or Joy, and your language and display preferences, are saved only on this device. They are not synced to your account and are not sent to the AI service. You can change or clear them in Settings.",
    "Conversations with the companion are for this session only. The app does not save a transcript of this chat.",
    "To write a reply, your current message and short excerpts from this app's public library may be sent to the AI service that generates the reply. Your name, account details, companion choice, and language preference are not sent with it.",
    "Your journal, check-ins, and other personal records in this app are not used by the companion and are not part of its library.",
    "Please avoid sharing passwords, financial details, or other sensitive information in chat."
   ],
   "bn": [
    "জয়া বা জয়ের পছন্দ, আর আপনার ভাষা ও ডিসপ্লের পছন্দ শুধু এই ডিভাইসেই সংরক্ষিত থাকে। এগুলো আপনার অ্যাকাউন্টে সিঙ্ক হয় না এবং AI সেবার কাছে পাঠানোও হয় না। Settings থেকে এগুলো বদলাতে বা মুছে ফেলতে পারেন।",
    "সঙ্গীর সঙ্গে কথোপকথন শুধু এই সেশনের জন্য। এই অ্যাপ এই চ্যাটের কোনো লিখিত রেকর্ড সংরক্ষণ করে না।",
    "উত্তর লেখার জন্য আপনার বর্তমান বার্তা আর এই অ্যাপের পাবলিক লাইব্রেরির ছোট ছোট অংশ উত্তর তৈরি করা AI সেবার কাছে পাঠানো হতে পারে। আপনার নাম, অ্যাকাউন্টের তথ্য, সঙ্গীর পছন্দ আর ভাষার পছন্দ এর সঙ্গে পাঠানো হয় না।",
    "এই অ্যাপে আপনার জার্নাল, চেক-ইন আর অন্যান্য ব্যক্তিগত রেকর্ড সঙ্গী ব্যবহার করে না, আর সেগুলো এর লাইব্রেরির অংশও নয়।",
    "অনুগ্রহ করে চ্যাটে পাসওয়ার্ড, আর্থিক তথ্য বা অন্য সংবেদনশীল তথ্য দেবেন না।"
   ]
  },
  "keywords": [
   "privacy",
   "data",
   "saved",
   "journal",
   "choice",
   "local",
   "sync",
   "delete",
   "গোপনীয়তা",
   "তথ্য",
   "সংরক্ষিত",
   "জার্নাল",
   "পছন্দ",
   "ডিভাইসে",
   "সিঙ্ক",
   "মুছুন",
   "privacy",
   "data save",
   "journal",
   "pochondo",
   "device e thake",
   "muche felo"
  ]
 },
 {
  "id": "microphone",
  "title": {
   "en": "Microphone and voice input",
   "bn": "মাইক্রোফোন আর ভয়েস ইনপুট"
  },
  "body": {
   "en": [
    "Voice input is optional and only starts after you allow it. The microphone listens only while you press the talk button.",
    "Voice input uses your browser's speech recognition. In Chrome, your voice is sent to Google to turn it into text — it does not stay only on your phone. This app does not record or store your voice.",
    "You can always type instead. Typing avoids the microphone and browser speech recognition."
   ],
   "bn": [
    "ভয়েস ইনপুট ঐচ্ছিক এবং আপনি অনুমতি দেওয়ার পরই কেবল শুরু হয়। আপনি কথা বলার বোতাম চাপলেই কেবল মাইক্রোফোন শোনে।",
    "ভয়েস ইনপুটে আপনার ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয়। Chrome-এ আপনার কণ্ঠ লেখায় রূপান্তরের জন্য Google-এর কাছে পাঠানো হয় — এটি শুধু আপনার ফোনেই থাকে না। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না।",
    "আপনি সবসময় টাইপ করে লিখতে পারেন। টাইপ করলে মাইক্রোফোন আর ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয় না।"
   ]
  },
  "keywords": []
 },
 {
  "id": "voices",
  "title": {
   "en": "About the voices",
   "bn": "কণ্ঠ সম্পর্কে"
  },
  "body": {
   "en": [
    "Joya and Joy speak with computer-generated voices. They are not recordings of real people.",
    "Fixed calming lines are prepared in advance and play from the app. Other replies are spoken by your browser, which may use an online voice depending on your device.",
    "If a Bangla voice is not available on your device, Bangla replies are shown as text with captions rather than spoken in an English voice.",
    "You can mute the voice and read captions instead at any time."
   ],
   "bn": [
    "জয়া আর জয় কম্পিউটারে তৈরি কণ্ঠে কথা বলে। এগুলো সত্যিকারের মানুষের রেকর্ড করা কণ্ঠ নয়।",
    "নির্দিষ্ট শান্ত করার লাইনগুলো আগে থেকে তৈরি থাকে এবং অ্যাপ থেকেই বাজে। অন্য উত্তরগুলো আপনার ব্রাউজার বলে শোনায় — ডিভাইস অনুযায়ী এটি অনলাইন কণ্ঠও ব্যবহার করতে পারে।",
    "আপনার ডিভাইসে বাংলা কণ্ঠ না থাকলে বাংলা উত্তর ইংরেজি কণ্ঠে না বলে লেখা আর ক্যাপশন হিসেবে দেখানো হয়।",
    "যেকোনো সময় কণ্ঠ বন্ধ করে ক্যাপশন পড়তে পারেন।"
   ]
  },
  "keywords": []
 },
 {
  "id": "guest",
  "title": {
   "en": "Using the companion as a guest",
   "bn": "গেস্ট হিসেবে সঙ্গী ব্যবহার"
  },
  "body": {
   "en": [
    "You do not need an account to use Joya or Joy. Guest use includes the same calming steps, captions, and crisis buttons.",
    "Guest conversations are session-only and are not saved. Your companion choice is kept on this device so you do not have to choose again each time; you can clear it in Settings."
   ],
   "bn": [
    "জয়া বা জয় ব্যবহার করতে অ্যাকাউন্ট লাগে না। গেস্ট হিসেবেও একই শান্ত করার ধাপ, ক্যাপশন আর সংকটের বোতাম পাওয়া যায়।",
    "গেস্ট কথোপকথন শুধু এই সেশনের জন্য এবং সংরক্ষিত হয় না। আপনার সঙ্গীর পছন্দ এই ডিভাইসে থাকে, যাতে প্রতিবার আবার বেছে নিতে না হয়; Settings থেকে এটি মুছে ফেলতে পারেন।"
   ]
  },
  "keywords": []
 },
 {
  "id": "language",
  "title": {
   "en": "Language",
   "bn": "ভাষা"
  },
  "body": {
   "en": [
    "The app opens in English by default. Use the language toggle to switch between English and Bangla — the companion's text, captions, and voice follow the language you choose.",
    "You can also type in Roman Bangla. Replies follow the app language you have selected."
   ],
   "bn": [
    "অ্যাপটি ডিফল্টভাবে ইংরেজিতে খোলে। ভাষার টগল দিয়ে ইংরেজি আর বাংলার মধ্যে বদলাতে পারেন — সঙ্গীর লেখা, ক্যাপশন আর কণ্ঠ আপনার বেছে নেওয়া ভাষা অনুসরণ করে।",
    "আপনি রোমান বাংলাতেও টাইপ করতে পারেন। উত্তর আপনার বেছে নেওয়া অ্যাপের ভাষাতেই আসবে।"
   ]
  },
  "keywords": [
   "language",
   "bangla",
   "english",
   "roman bangla",
   "switch",
   "ভাষা",
   "বাংলা",
   "ইংরেজি",
   "রোমান বাংলা",
   "বদলান",
   "bhasha",
   "bangla",
   "english",
   "roman bangla",
   "bodlano"
  ]
 },
 {
  "id": "controls",
  "title": {
   "en": "Calm-motion and low-data controls",
   "bn": "শান্ত-গতি আর কম-ডেটা নিয়ন্ত্রণ"
  },
  "body": {
   "en": [
    "Calm motion reduces or stops blinking, breathing, and head movement, leaving a still portrait. Captions, text, and all buttons keep working.",
    "Low data reduces downloads: the companion uses a still portrait and text first, and voice lines load only when needed. This can help on slow or metered connections.",
    "If your device is set to reduce motion, the companion respects that setting. You can change these controls at any time in the companion screen or Settings."
   ],
   "bn": [
    "শান্ত-গতি চোখের পলক, শ্বাসের নড়াচড়া আর মাথার নড়াচড়া কমিয়ে দেয় বা থামিয়ে দেয়, তখন স্থির ছবি থাকে। ক্যাপশন, লেখা আর সব বোতাম আগের মতোই কাজ করে।",
    "কম-ডেটা ডাউনলোড কমায়: সঙ্গী আগে স্থির ছবি আর লেখা ব্যবহার করে, আর কণ্ঠের লাইন দরকার হলেই কেবল লোড হয়। ধীর বা মিটারযুক্ত সংযোগে এটি সাহায্য করতে পারে।",
    "আপনার ডিভাইসে নড়াচড়া কমানোর সেটিং চালু থাকলে সঙ্গী সেটি মেনে চলে। সঙ্গীর স্ক্রিন বা Settings থেকে যেকোনো সময় এই নিয়ন্ত্রণগুলো বদলাতে পারেন।"
   ]
  },
  "keywords": [
   "calm motion",
   "animation",
   "switch companion",
   "clear choice",
   "settings",
   "শান্ত গতি",
   "অ্যানিমেশন",
   "সঙ্গী বদলান",
   "পছন্দ মুছুন",
   "সেটিংস",
   "calm motion",
   "animation bondho",
   "sangi bodlano",
   "settings"
  ]
 }
];
export const HELP_FAQ: HelpFaqContent[] = [
 {
  "id": "real_person",
  "q": {
   "en": "Is Joya or Joy a real person?",
   "bn": "জয়া বা জয় কি সত্যিকারের মানুষ?"
  },
  "a": {
   "en": "No. They are original AI characters made for this app, with computer-generated voices. They are not counsellors, doctors, or an emergency service.",
   "bn": "না। তারা এই অ্যাপের জন্য বানানো মৌলিক AI চরিত্র, আর তাদের কণ্ঠ কম্পিউটারে তৈরি। তারা কাউন্সেলর, ডাক্তার বা জরুরি সেবা নয়।"
  }
 },
 {
  "id": "diagnose",
  "q": {
   "en": "Can they tell me what is wrong with me, or what medicine to take?",
   "bn": "তারা কি বলতে পারে আমার কী হয়েছে, বা কোন ওষুধ খাব?"
  },
  "a": {
   "en": "No. They cannot diagnose or treat any condition, and they cannot advise on medicine. For medical questions, please talk to a qualified health professional. If symptoms feel urgent, call 999.",
   "bn": "না। তারা কোনো রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর ওষুধ সম্পর্কে পরামর্শও দিতে পারে না। চিকিৎসা সংক্রান্ত প্রশ্নে অনুগ্রহ করে যোগ্য স্বাস্থ্যসেবা প্রদানকারীর সঙ্গে কথা বলুন। উপসর্গ জরুরি মনে হলে 999-এ কল করুন।"
  }
 },
 {
  "id": "crisis_now",
  "q": {
   "en": "I feel unsafe right now. What should I do?",
   "bn": "এই মুহূর্তে আমার নিরাপদ লাগছে না। কী করব?"
  },
  "a": {
   "en": "Call 999 now — it is free and open 24 hours. Kaan Pete Roi (09612-119911) offers emotional support daily 3pm–3am. If someone is nearby, please tell them and stay with them.",
   "bn": "এখনই 999-এ কল করুন — এটি ফ্রি এবং ২৪ ঘণ্টা খোলা। কান পেতে রই (09612-119911) প্রতিদিন বিকেল ৩টা–রাত ৩টা মানসিক সমর্থন দেয়। কাছাকাছি কেউ থাকলে তাকে জানান এবং তার সঙ্গে থাকুন।"
  }
 },
 {
  "id": "chest_pain",
  "q": {
   "en": "I have chest pain. Should I do breathing exercises?",
   "bn": "আমার বুকে ব্যথা হচ্ছে। শ্বাসের অনুশীলন করব?"
  },
  "a": {
   "en": "Chest pain can be a medical emergency. Please call 999 or go to the nearest hospital first — do not assume it is panic.",
   "bn": "বুকে ব্যথা চিকিৎসাগত জরুরি অবস্থা হতে পারে। অনুগ্রহ করে আগে 999-এ কল করুন অথবা কাছের হাসপাতালে যান — এটিকে প্যানিক ধরে নেবেন না।"
  }
 },
 {
  "id": "saved_chat",
  "q": {
   "en": "Is my conversation saved?",
   "bn": "আমার কথোপকথন কি সংরক্ষিত হয়?"
  },
  "a": {
   "en": "No. Companion conversations are for this session only, and the app does not save a transcript of this chat. Your companion and language choices are saved only on this device.",
   "bn": "না। সঙ্গীর সঙ্গে কথোপকথন শুধু এই সেশনের জন্য, আর এই অ্যাপ এই চ্যাটের কোনো লিখিত রেকর্ড সংরক্ষণ করে না। আপনার সঙ্গী আর ভাষার পছন্দ শুধু এই ডিভাইসেই সংরক্ষিত থাকে।"
  }
 },
 {
  "id": "mic_privacy",
  "q": {
   "en": "What happens to my voice if I use the microphone?",
   "bn": "মাইক্রোফোন ব্যবহার করলে আমার কণ্ঠের কী হয়?"
  },
  "a": {
   "en": "The microphone only listens while you press the talk button. In Chrome, your voice is sent to Google to turn it into text. This app does not record or store your voice. You can always type instead.",
   "bn": "আপনি কথা বলার বোতাম চাপলেই কেবল মাইক্রোফোন শোনে। Chrome-এ আপনার কণ্ঠ লেখায় রূপান্তরের জন্য Google-এর কাছে পাঠানো হয়। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না। আপনি সবসময় টাইপ করে লিখতে পারেন।"
  }
 },
 {
  "id": "guest",
  "q": {
   "en": "Do I need an account?",
   "bn": "আমার কি অ্যাকাউন্ট লাগবে?"
  },
  "a": {
   "en": "No. You can use Joya or Joy as a guest, with the same calming steps, captions, and crisis buttons.",
   "bn": "না। গেস্ট হিসেবেই জয়া বা জয় ব্যবহার করতে পারেন, একই শান্ত করার ধাপ, ক্যাপশন আর সংকটের বোতামসহ।"
  }
 },
 {
  "id": "switch",
  "q": {
   "en": "Can I switch between Joya and Joy?",
   "bn": "জয়া আর জয়ের মধ্যে বদলাতে পারি?"
  },
  "a": {
   "en": "Yes, at any time. Your choice is saved only on this device and is not sent to the AI service. You can clear it in Settings.",
   "bn": "হ্যাঁ, যেকোনো সময়। আপনার পছন্দ শুধু এই ডিভাইসেই সংরক্ষিত থাকে এবং AI সেবার কাছে পাঠানো হয় না। Settings থেকে এটি মুছে ফেলতে পারেন।"
  }
 },
 {
  "id": "language",
  "q": {
   "en": "Can I use Bangla?",
   "bn": "বাংলা ব্যবহার করতে পারি?"
  },
  "a": {
   "en": "Yes. Use the language toggle to switch between English and Bangla. Text, captions, and voice follow your choice. You can also type in Roman Bangla.",
   "bn": "হ্যাঁ। ভাষার টগল দিয়ে ইংরেজি আর বাংলার মধ্যে বদলাতে পারেন। লেখা, ক্যাপশন আর কণ্ঠ আপনার পছন্দ অনুসরণ করে। রোমান বাংলাতেও টাইপ করতে পারেন।"
  }
 },
 {
  "id": "motion_data",
  "q": {
   "en": "The movement bothers me, or my connection is slow. What can I do?",
   "bn": "নড়াচড়া বিরক্ত লাগছে, বা আমার সংযোগ ধীর। কী করতে পারি?"
  },
  "a": {
   "en": "Turn on Calm motion for a still portrait, or Low data to reduce downloads and load voice lines only when needed. Captions and crisis buttons keep working either way.",
   "bn": "স্থির ছবির জন্য শান্ত-গতি চালু করুন, অথবা ডাউনলোড কমাতে আর দরকার হলেই কণ্ঠের লাইন লোড করতে কম-ডেটা চালু করুন। দুই ক্ষেত্রেই ক্যাপশন আর সংকটের বোতাম কাজ করে।"
  }
 },
 {
  "id": "under_18",
  "q": {
   "en": "I am under 18. Can I use the companion?",
   "bn": "আমার বয়স ১৮-এর কম। আমি কি সঙ্গী ব্যবহার করতে পারি?"
  },
  "a": {
   "en": "You can use the calming steps and information here. Please also tell a trusted adult how you are feeling — you do not have to carry this alone. In an emergency, call 999.",
   "bn": "এখানকার শান্ত করার ধাপ আর তথ্য ব্যবহার করতে পারেন। অনুগ্রহ করে বিশ্বস্ত কোনো বড় মানুষকেও আপনার অনুভূতির কথা জানান — এটা একা বয়ে বেড়াতে হবে না। জরুরি অবস্থায় 999-এ কল করুন।"
  }
 },
 {
  "id": "wrong_answer",
  "q": {
   "en": "What if Joya or Joy says something wrong?",
   "bn": "জয়া বা জয় ভুল কিছু বললে কী হবে?"
  },
  "a": {
   "en": "They can make mistakes, especially on questions outside this app's library. If a reply does not seem right, trust the crisis buttons and qualified professionals over the companion, and consider telling a person you trust.",
   "bn": "তাদের ভুল হতে পারে, বিশেষ করে এই অ্যাপের লাইব্রেরির বাইরের প্রশ্নে। কোনো উত্তর ঠিক মনে না হলে সঙ্গীর চেয়ে সংকটের বোতাম আর যোগ্য পেশাদারদের ওপর আস্থা রাখুন, আর বিশ্বস্ত কাউকে জানানোর কথা ভাবুন।"
  }
 }
];
