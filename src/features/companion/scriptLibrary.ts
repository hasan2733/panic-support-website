/**
 * Fixed companion script lines (EN + BN), adapted from the companion
 * script pack (SCRIPTS.md, 2026-12-28). Both companions are original
 * AI characters and speak these with device TTS (both voices are
 * TTS, no self-recording, no real person's likeness or voice).
 * Crisis/medical lines are deterministic and never wait for an LLM:
 * 999 first, then Kaan Pete Roi 09612-119911 daily 3pm-3am (not
 * 24/7, not described as free). Numbers stay in Latin digits in the
 * Bangla lines so TTS reads them reliably.
 *
 * Bangla wording needs Abid's native review before shipping.
 *
 * Lines with `audioId` have approved fixed MP3s (Joya Aria/Nabanita,
 * Joy Andrew/Pradeep) under public/companion/audio/; their EN/BN text
 * is the exact spoken caption, Bangla in the আপনি register
 * (bn-apni-overrides.json applied). Audio is fetched per line, on
 * demand, for the chosen companion+language only — never precached,
 * never bulk-downloaded (see voice.ts groups core/calm/friend/system).
 */
import type {
  AvatarExpression,
  CompanionId,
  CompanionLang,
} from './companionTypes';

export type ScriptCategory =
  | 'welcome'
  | 'friend'
  | 'panic-guide'
  | 'breathing'
  | 'grounding'
  | 'medical'
  | 'crisis'
  | 'closing'
  | 'offline'
  | 'system';

export interface ScriptLine {
  id: string;
  /**
   * Fixed-audio pack id (public/companion/audio/<persona>/<lang>/<audioId>.mp3).
   * Caption text below is the exact spoken text of that MP3 (Bangla in
   * the আপনি register). Lines without audioId have no approved MP3 and
   * fall back to device TTS / captions only — see voice.ts.
   */
  audioId?: string;
  category: ScriptCategory;
  expression: AvatarExpression;
  /** `{name}` is replaced with the companion's name in that language. */
  text: Record<CompanionLang, string>;
}

export const SCRIPT_LINES: ScriptLine[] = [
  {
    id: 'intro',
    audioId: 'greet_first_joya',
    category: 'welcome',
    expression: 'smile',
    text: {
      en: "Hi, I'm {name}. I'm an AI companion in this app — not a real person, and not a counsellor or doctor. I'm here to keep you company and walk through calming steps with you.",
      bn: 'হাই, আমি {name}। আমি এই অ্যাপের একজন এআই সঙ্গী — সত্যিকারের মানুষ নই, কাউন্সেলর বা ডাক্তারও নই। আমি আপনার পাশে থাকতে আর শান্ত হওয়ার ধাপগুলো একসঙ্গে করতে এসেছি।',
    },
  },
  {
    id: 'here',
    category: 'welcome',
    expression: 'smile',
    text: {
      en: "I'm an AI companion in this app. If someone you trust is nearby, being with them can help too.",
      bn: 'আমি এই অ্যাপের একজন এআই সঙ্গী। বিশ্বাসের কেউ কাছে থাকলে তাঁর পাশে থাকাও সাহায্য করতে পারে।',
    },
  },
  {
    id: 'breathe-in',
    audioId: 'guide_breathe_in',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: 'Breathe in slowly with me… two… three… four.',
      bn: 'আমার সঙ্গে ধীরে শ্বাস নিন… দুই… তিন… চার।',
    },
  },
  {
    id: 'breathe-again',
    audioId: 'guide_breathe_again',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: "Again, at your own pace. In… and out. There's no hurry, and no score.",
      bn: 'আবার, নিজের গতিতে। শ্বাস নিন… ছেড়ে দিন। কোনো তাড়া নেই, কোনো নম্বরও নেই।',
    },
  },
  {
    id: 'breathe-well',
    category: 'breathing',
    expression: 'smile',
    text: {
      en: "You're doing well. One breath at a time.",
      bn: 'ভালো করছেন। একটা একটা করে শ্বাস।',
    },
  },
  {
    id: 'ground-see',
    audioId: 'ground_5_see',
    category: 'grounding',
    expression: 'neutral',
    text: {
      en: 'Name five things you can see. Say them out loud or just notice them one by one.',
      bn: 'যে পাঁচটা জিনিস দেখতে পাচ্ছেন, সেগুলোর নাম বলুন। মুখে বলতে পারেন, অথবা একটা একটা করে শুধু খেয়াল করুন।',
    },
  },
  {
    id: 'ground-touch',
    audioId: 'ground_4_touch',
    category: 'grounding',
    expression: 'neutral',
    text: {
      en: 'Now four things you can touch — the chair under you, your clothes, the floor, anything nearby.',
      bn: 'এবার চারটা জিনিস, যা ছুঁতে পারেন — নিচের চেয়ার, আপনার জামা, মেঝে, কাছের যেকোনো কিছু।',
    },
  },
  {
    id: 'ground-hear',
    audioId: 'ground_3_hear',
    category: 'grounding',
    expression: 'neutral',
    text: {
      en: 'Three sounds you can hear, near or far.',
      bn: 'তিনটা শব্দ, যা শুনতে পাচ্ছেন — কাছের হোক বা দূরের।',
    },
  },
  {
    id: 'ground-smell',
    audioId: 'ground_2_smell',
    category: 'grounding',
    expression: 'neutral',
    text: {
      en: "Two things you can smell. If nothing comes to mind, that's fine — notice the air itself.",
      bn: 'দুটো গন্ধ, যা পাচ্ছেন। কিছু মনে না এলে ঠিক আছে — বাতাসটাকেই খেয়াল করুন।',
    },
  },
  {
    id: 'ground-taste',
    audioId: 'ground_1_taste',
    category: 'grounding',
    expression: 'smile',
    text: {
      en: 'One thing you can taste, or take one slow breath and notice how the air feels.',
      bn: 'একটা স্বাদ, অথবা একটা ধীর শ্বাস নিয়ে বাতাসটা কেমন লাগছে খেয়াল করুন।',
    },
  },
  {
    id: 'crisis-999',
    audioId: 'crisis_999_first',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: "Thank you for telling me. If you might act on thoughts of harming yourself, or you feel unsafe right now, please call 999 immediately, or ask someone nearby to stay with you.",
      bn: 'আপনি আমাকে বলেছেন, ধন্যবাদ। নিজের ক্ষতি করার ভাবনা অনুযায়ী কিছু করে ফেলতে পারেন মনে হলে, বা এখন নিরাপদ না লাগলে, এখনই ৯৯৯-এ কল করুন, অথবা কাছের কাউকে পাশে থাকতে বলুন।',
    },
  },
  {
    id: 'crisis-kaan',
    audioId: 'crisis_kaan',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: 'You can also talk to Kaan Pete Roi at 09612-119911. They listen from 3 in the afternoon to 3 at night, every day.',
      bn: 'কান পেতে রই-তেও কথা বলতে পারেন: 09612-119911। প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত তাঁরা শোনেন।',
    },
  },
  {
    id: 'crisis-chest',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: 'Chest pain or trouble breathing needs urgent medical help. Please call 999.',
      bn: 'বুকে ব্যথা বা শ্বাসকষ্ট হলে জরুরি চিকিৎসা দরকার। ৯৯৯-এ কল করুন।',
    },
  },
  {
    id: 'stay',
    category: 'closing',
    expression: 'smile',
    text: {
      en: "I'll stay here with you for a while. We don't have to fix everything now.",
      bn: 'আমি কিছুক্ষণ আপনার পাশে থাকছি। এখনই সব ঠিক করতে হবে না।',
    },
  },
  {
    id: 'wave',
    audioId: 'body_wave',
    category: 'closing',
    expression: 'neutral',
    text: {
      // Honest wording: no guaranteed timing, no false reassurance.
      en: "Strong waves of panic usually rise, peak, and then come down — I can't promise exactly when. We can go step by step in the app, and a person nearby can help too.",
      bn: 'প্যানিকের তীব্র ঢেউ সাধারণত ওঠে, চূড়ায় যায়, তারপর নামে — ঠিক কখন নামবে আমি কথা দিতে পারি না। অ্যাপে ধাপে ধাপে এগোতে পারি, আর কাছের কোনো মানুষও সাহায্য করতে পারেন।',
    },
  },
  {
    id: 'hardest',
    category: 'closing',
    expression: 'neutral',
    text: {
      en: "When you're ready, tell me what feels hardest right now.",
      bn: 'যখন প্রস্তুত হবেন, বলুন এখন সবচেয়ে কঠিন কী লাগছে।',
    },
  },
  {
    id: 'trusted',
    category: 'closing',
    expression: 'smile',
    text: {
      en: "Consider telling a trusted person how you're feeling today.",
      bn: 'আজ কেমন লাগছে, বিশ্বাসের কাউকে বলার কথা ভাবুন।',
    },
  },

  // ---- Greeting / AI disclosure (appended; existing ids unchanged) ----
  {
    id: 'greet-returning',
    audioId: 'greet_returning',
    category: 'welcome',
    expression: 'smile',
    text: {
      en: 'Welcome back. How are you feeling right now — calm, uneasy, or somewhere in between?',
      bn: 'আবার স্বাগতম। এখন কেমন লাগছে — শান্ত, অস্বস্তি, নাকি মাঝামাঝি কিছু?',
    },
  },
  {
    id: 'greet-choice',
    audioId: 'greet_choice',
    category: 'welcome',
    expression: 'smile',
    text: {
      en: 'We can just talk for a bit, do a breathing exercise together, or I can quietly stay here with you. What sounds best?',
      bn: 'আমরা একটু গল্প করতে পারি, একসঙ্গে শ্বাসের ব্যায়াম করতে পারি, অথবা আমি চুপচাপ আপনার পাশে থাকতে পারি। কোনটা ভালো লাগবে?',
    },
  },
  {
    id: 'intro-limits',
    audioId: 'greet_limits',
    category: 'welcome',
    expression: 'neutral',
    text: {
      en: "I can't diagnose anything or replace a doctor or counsellor. If things ever feel unsafe, please call 999 or reach out to a person you trust.",
      bn: 'আমি কোনো রোগ নির্ণয় করতে পারি না, ডাক্তার বা কাউন্সেলরের বিকল্পও নই। কখনো নিরাপদ না লাগলে ৯৯৯-এ কল করুন, অথবা বিশ্বাসের কোনো মানুষের কাছে যান।',
    },
  },
  {
    id: 'intro-voice',
    audioId: 'greet_voice_label',
    category: 'welcome',
    expression: 'neutral',
    text: {
      en: "My voice is computer-generated, and I don't have feelings — but the calming steps we do together are real, and you can stop or switch anytime.",
      bn: 'আমার কণ্ঠ কম্পিউটারে তৈরি, আর আমার অনুভূতি নেই — কিন্তু আমরা একসঙ্গে যে শান্ত হওয়ার ধাপগুলো করব, সেগুলো সত্যি। আপনি যেকোনো সময় থামতে বা বদলাতে পারেন।',
    },
  },

  // ---- Friend mode ----
  {
    id: 'friend-opener-day',
    audioId: 'friend_opener_01',
    category: 'friend',
    expression: 'smile',
    text: {
      en: 'How has your day been so far? No need for a long answer — even one word is fine.',
      bn: 'আজকের দিনটা কেমন গেল? লম্বা উত্তর লাগবে না — একটা শব্দেই হবে।',
    },
  },
  {
    id: 'friend-opener-sleep',
    audioId: 'friend_opener_04',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: 'How did you sleep last night?',
      bn: 'কাল রাতে ঘুম কেমন হয়েছে?',
    },
  },
  {
    id: 'friend-opener-mind',
    audioId: 'friend_opener_05',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: 'Is there anything on your mind that keeps coming back?',
      bn: 'মাথায় এমন কিছু ঘুরছে, যা বারবার ফিরে আসছে?',
    },
  },
  {
    id: 'friend-no-pressure',
    audioId: 'friend_opener_08',
    category: 'friend',
    expression: 'smile',
    text: {
      en: 'No pressure to feel better quickly. We can take this one minute at a time.',
      bn: 'তাড়াতাড়ি ভালো লাগতেই হবে, এমন কোনো চাপ নেই। এক মিনিট এক মিনিট করে এগোই।',
    },
  },
  {
    id: 'dont-know',
    audioId: 'error_dont_know',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: "I don't know the answer to that, and I don't want to guess about your health. A doctor or counsellor would be the right person for that question.",
      bn: 'এটার উত্তর আমি জানি না, আর আপনার স্বাস্থ্য নিয়ে অনুমান করতে চাই না। এই প্রশ্নের জন্য ডাক্তার বা কাউন্সেলরই ঠিক মানুষ।',
    },
  },
  {
    id: 'break-nudge',
    audioId: 'break_nudge',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: "We've been talking a while. A short break, some fresh air, or a message to a real person might do you good.",
      bn: 'আমরা অনেকক্ষণ কথা বলছি। ছোট্ট একটা বিরতি, একটু খোলা বাতাস, বা সত্যিকারের কোনো মানুষকে মেসেজ — এতে ভালো লাগতে পারে।',
    },
  },
  {
    id: 'break-real-people',
    audioId: 'break_real_people',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: "I'm an AI, so I can't replace the people in your life. The more support you have from real people, the stronger your safety net.",
      bn: 'আমি একজন এআই, তাই আপনার জীবনের মানুষদের জায়গা নিতে পারি না। সত্যিকারের মানুষদের সমর্থন যত বেশি, আপনার নিরাপত্তার জাল তত শক্ত।',
    },
  },

  // ---- Panic guide (deterministic; breathing always has an exit) ----
  {
    id: 'panic-guide-start',
    audioId: 'guide_start',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: "Okay, let's slow this down together. First, if you can, sit down somewhere safe. I'll guide you step by step — you don't have to think ahead.",
      bn: 'ঠিক আছে, একসঙ্গে ধীরে ধীরে এগোই। প্রথমে পারলে নিরাপদ কোথাও বসে পড়ুন। আমি ধাপে ধাপে বলব — সামনে কী হবে, তা নিয়ে ভাবতে হবে না।',
    },
  },
  {
    id: 'panic-guide-check',
    audioId: 'guide_breathe_check',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: 'How does that feel now — a little easier, the same, or worse? Any answer is okay, it just helps me choose the next step with you.',
      bn: 'এখন কেমন লাগছে — একটু সহজ, একই রকম, নাকি আরও খারাপ? যেকোনো উত্তরই ঠিক আছে, এতে পরের ধাপটা একসঙ্গে ঠিক করতে সুবিধা হবে।',
    },
  },
  {
    id: 'panic-guide-stay',
    audioId: 'guide_stay',
    category: 'panic-guide',
    expression: 'smile',
    text: {
      en: "I'll stay here with you for a while. We don't have to fix everything right now — just this next minute, together.",
      bn: 'আমি কিছুক্ষণ আপনার পাশে থাকছি। এখনই সব ঠিক করতে হবে না — শুধু পরের এক মিনিট, একসঙ্গে।',
    },
  },
  {
    id: 'panic-guide-caution',
    category: 'panic-guide',
    expression: 'concerned',
    text: {
      en: "I can't tell what physical symptoms mean. If you have chest pain or pressure, trouble breathing, fainting, or symptoms that are new, severe, or different from usual, call 999 first or seek urgent care instead of assuming it is panic.",
      bn: 'শারীরিক লক্ষণের মানে আমি বলতে পারি না। বুকে ব্যথা বা চাপ, শ্বাসকষ্ট, অজ্ঞান হয়ে যাওয়া, অথবা নতুন, গুরুতর বা স্বাভাবিকের চেয়ে আলাদা লক্ষণ থাকলে প্যানিক ধরে না নিয়ে প্রথমে ৯৯৯-এ কল করুন বা জরুরি যত্ন নিন।',
    },
  },
  {
    id: 'body-sit',
    audioId: 'body_sit',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: "If you're standing, please sit or lean against something steady. Feeling dizzy or shaky is a good reason to sit down first.",
      bn: 'দাঁড়িয়ে থাকলে বসে পড়ুন, অথবা শক্ত কিছুর সঙ্গে হেলান দিন। মাথা ঘোরা বা কাঁপুনি লাগলে আগে বসাটাই ভালো।',
    },
  },
  {
    id: 'body-cold-water',
    audioId: 'body_cold_water',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: 'If you can, splash some cold water on your face, or hold something cold like a bottle or an ice cube. The cold feeling can help your body settle.',
      bn: 'পারলে মুখে ঠান্ডা পানির ঝাপটা দিন, অথবা বোতল বা বরফের মতো ঠান্ডা কিছু ধরে রাখুন। ঠান্ডার অনুভূতিটা শরীরকে শান্ত হতে সাহায্য করতে পারে।',
    },
  },
  {
    id: 'body-feet',
    audioId: 'body_feet',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: 'Press your feet flat on the floor and notice the ground holding you up.',
      bn: 'পা দুটো মেঝেতে সমান করে রাখুন, আর খেয়াল করুন মাটি আপনাকে ধরে রেখেছে।',
    },
  },

  // ---- Breathing additions ----
  {
    id: 'breathe-intro',
    audioId: 'guide_breathe_intro',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: "Let's breathe together. There's no perfect way to do this, and if breathing exercises feel worse, tell me and we'll try something else.",
      bn: 'একসঙ্গে শ্বাস নিই। এটা নিখুঁতভাবে করার কিছু নেই। শ্বাসের ব্যায়ামে আরও খারাপ লাগলে আমাকে বলুন, অন্য কিছু চেষ্টা করব।',
    },
  },
  {
    id: 'breathe-hold',
    audioId: 'guide_breathe_hold',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: "Hold gently… two… three… four. Only if that's comfortable.",
      bn: 'হালকা করে ধরে রাখুন… দুই… তিন… চার। শুধু যদি আরাম লাগে।',
    },
  },
  {
    id: 'breathe-out',
    audioId: 'guide_breathe_out',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: 'Now let it out slowly… two… three… four… five… six.',
      bn: 'এবার ধীরে ছেড়ে দিন… দুই… তিন… চার… পাঁচ… ছয়।',
    },
  },
  {
    id: 'breathe-check',
    category: 'breathing',
    expression: 'neutral',
    text: {
      en: 'How does that feel now — a little easier, the same, or worse?',
      bn: 'এখন কেমন লাগছে — একটু সহজ, একই রকম, নাকি আরও খারাপ?',
    },
  },

  // ---- Grounding additions ----
  {
    id: 'ground-intro',
    audioId: 'ground_intro',
    category: 'grounding',
    expression: 'neutral',
    text: {
      en: "Let's ground ourselves in the room around you. I'll ask one sense at a time — take as long as you need.",
      bn: 'চারপাশের ঘরটার দিকে মন দিই। আমি একটা একটা করে ইন্দ্রিয়ের কথা জিজ্ঞেস করব — যত সময় লাগে নিন।',
    },
  },
  {
    id: 'ground-done',
    audioId: 'ground_done',
    category: 'grounding',
    expression: 'smile',
    text: {
      en: "You did that. You're here, in this room, in this moment. How does your body feel now compared to a minute ago?",
      bn: 'হয়ে গেছে। আপনি এখানেই আছেন, এই ঘরে, এই মুহূর্তে। এক মিনিট আগের তুলনায় শরীরটা এখন কেমন লাগছে?',
    },
  },

  // ---- Medical warning (deterministic; never breathing guidance) ----
  {
    id: 'medical-chest',
    audioId: 'medical_chest_pain',
    category: 'medical',
    expression: 'concerned',
    text: {
      en: "Chest pain or pressure, trouble breathing, pain spreading to your arm or jaw, or fainting can be signs of a medical emergency. Please call 999 now or get to a hospital — don't assume it's only panic.",
      bn: 'বুকে ব্যথা বা চাপ, শ্বাসকষ্ট, হাত বা চোয়ালে ছড়িয়ে যাওয়া ব্যথা, অথবা অজ্ঞান হয়ে যাওয়া জরুরি চিকিৎসার লক্ষণ হতে পারে। এখনই ৯৯৯-এ কল করুন বা হাসপাতালে যান — শুধু প্যানিক ধরে নেবেন না।',
    },
  },
  {
    id: 'medical-first-time',
    audioId: 'medical_first_time',
    category: 'medical',
    expression: 'concerned',
    text: {
      en: "If this is the first time you feel like this, or it feels different from before, please get checked by a doctor. I can't tell what is causing it.",
      bn: 'এমনটা প্রথমবার হলে, বা আগের চেয়ে আলাদা লাগলে, ডাক্তার দেখিয়ে নিন। কী কারণে হচ্ছে, তা আমি বলতে পারি না।',
    },
  },
  {
    id: 'medical-nearby',
    audioId: 'medical_someone_nearby',
    category: 'medical',
    expression: 'concerned',
    text: {
      en: 'If you can, ask someone nearby to stay with you until help comes or you feel steadier.',
      bn: 'পারলে কাছের কাউকে বলুন, সাহায্য না আসা পর্যন্ত বা একটু স্থির না লাগা পর্যন্ত পাশে থাকতে।',
    },
  },
  {
    id: 'medical-after',
    audioId: 'medical_after',
    category: 'medical',
    expression: 'neutral',
    text: {
      en: "Even if it passes, it's worth telling a doctor what happened, especially if it happens again.",
      bn: 'কেটে গেলেও যা হয়েছে তা ডাক্তারকে জানানো ভালো, বিশেষ করে আবার হলে।',
    },
  },

  // ---- Crisis additions (999-first lines above stay first) ----
  {
    id: 'crisis-stay',
    audioId: 'crisis_stay',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: "Please don't stay alone with this if you can help it. Is there one person — family, a friend, a neighbour — you could call or sit with right now?",
      bn: 'পারলে এটা নিয়ে একা থাকবেন না। এমন একজন মানুষ কি আছে — পরিবার, বন্ধু, প্রতিবেশী — যাকে এখনই কল করতে বা যার পাশে বসতে পারেন?',
    },
  },
  {
    id: 'crisis-no-shame',
    audioId: 'crisis_no_shame',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: 'Feeling this way is nothing to be ashamed of, and asking for help is a strong, sensible step.',
      bn: 'এমন লাগাটা লজ্জার কিছু নয়, আর সাহায্য চাওয়াটা সাহসী ও বুদ্ধিমানের কাজ।',
    },
  },

  // ---- Closing additions ----
  {
    id: 'closing-rest',
    audioId: 'closing_02',
    category: 'closing',
    expression: 'smile',
    text: {
      en: 'Rest a little now if you can. Sip some water, and be gentle with yourself for the next hour.',
      bn: 'পারলে এখন একটু বিশ্রাম নিন। অল্প পানি খান, আর পরের এক ঘণ্টা নিজের প্রতি নরম থাকুন।',
    },
  },
  {
    id: 'closing-doctor',
    audioId: 'closing_04',
    category: 'closing',
    expression: 'neutral',
    text: {
      en: 'If this keeps happening, talking to a doctor or counsellor can really help. I can help you think about what to say, if you like.',
      bn: 'এটা বারবার হতে থাকলে ডাক্তার বা কাউন্সেলরের সঙ্গে কথা বললে সত্যিই উপকার হতে পারে। চাইলে কী বলবেন, তা গুছিয়ে নিতে আমি সাহায্য করতে পারি।',
    },
  },

  // ---- Offline / error (fixed; 999 works without internet) ----
  {
    id: 'offline-notice',
    audioId: 'offline_notice',
    category: 'offline',
    expression: 'neutral',
    text: {
      en: "You're offline right now. I can still guide you through breathing, grounding, and your calm plan, and 999 works without internet.",
      bn: 'আপনি এখন অফলাইনে আছেন। তবু আমি শ্বাস, গ্রাউন্ডিং আর আপনার শান্ত হওয়ার পরিকল্পনার ধাপগুলো বলতে পারব, আর ৯৯৯ ইন্টারনেট ছাড়াই কাজ করে।',
    },
  },
  {
    id: 'offline-limit',
    audioId: 'offline_chat_limit',
    category: 'offline',
    expression: 'neutral',
    text: {
      en: "Free-form chat needs internet, so I can't answer new questions offline — but the calming steps and emergency numbers are always here.",
      bn: 'খোলামেলা চ্যাট করতে ইন্টারনেট লাগে, তাই অফলাইনে নতুন প্রশ্নের উত্তর দিতে পারব না — কিন্তু শান্ত হওয়ার ধাপ আর জরুরি নম্বরগুলো সবসময় এখানেই আছে।',
    },
  },
  {
    id: 'offline-rag-intro',
    category: 'offline',
    expression: 'neutral',
    text: {
      en: "I couldn't reach the online reply just now, so here is a short part from this app's own guide instead:",
      bn: 'এই মুহূর্তে অনলাইন উত্তরটা পাওয়া যাচ্ছে না, তাই অ্যাপের নিজের গাইড থেকে ছোট্ট একটা অংশ দিচ্ছি:',
    },
  },
  {
    id: 'error-generic',
    audioId: 'error_generic',
    category: 'offline',
    expression: 'concerned',
    text: {
      en: "Something went wrong on my side. The calming steps and the 999 button still work — let's use those while this sorts itself out.",
      bn: 'আমার দিকে কিছু একটা সমস্যা হয়েছে। শান্ত হওয়ার ধাপ আর ৯৯৯ বোতাম এখনো কাজ করে — এটা ঠিক না হওয়া পর্যন্ত ওগুলোই ব্যবহার করি।',
    },
  },
  {
    id: 'error-slow',
    audioId: 'error_slow',
    category: 'offline',
    expression: 'neutral',
    text: {
      en: "That reply is taking a while. You don't have to wait — breathing, grounding, and emergency help are right here.",
      bn: 'উত্তরটা আসতে সময় লাগছে। অপেক্ষা করতে হবে না — শ্বাস, গ্রাউন্ডিং আর জরুরি সাহায্য এখানেই আছে।',
    },
  },

  // ---- Fixed-audio pack lines (2026-12-28; captions = exact MP3 text,
  // Bangla আপনি register; switch lines exist only for the named
  // persona/language — voice.ts enforces availability) ----
  {
    id: 'friend-opener-okay',
    audioId: 'friend_opener_02',
    category: 'friend',
    expression: 'smile',
    text: {
      en: "What's one small thing that went okay today, even a tiny one?",
      bn: 'আজ ছোট্ট হলেও কোন জিনিসটা মোটামুটি ভালো গেছে?',
    },
  },
  {
    id: 'friend-opener-food',
    audioId: 'friend_opener_03',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: 'Have you had some water and something to eat today?',
      bn: 'আজ পানি আর কিছু খেয়েছেন তো?',
    },
  },
  {
    id: 'friend-opener-talk-or-light',
    audioId: 'friend_opener_06',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: 'Would it help to talk about it, or would you rather we think about something lighter for a while?',
      bn: 'এটা নিয়ে কথা বললে ভালো লাগবে, নাকি কিছুক্ষণ হালকা কিছু নিয়ে ভাববো?',
    },
  },
  {
    id: 'friend-opener-hardest',
    audioId: 'friend_opener_07',
    category: 'friend',
    expression: 'neutral',
    text: {
      en: "Opening the app instead of carrying this alone was a good step. What feels hardest right now?",
      bn: 'একা একা বয়ে না বেড়িয়ে অ্যাপটা খোলা ভালো পদক্ষেপ ছিল। এখন সবচেয়ে কঠিন কী লাগছে?',
    },
  },
  {
    id: 'body-loosen',
    audioId: 'body_loosen',
    category: 'panic-guide',
    expression: 'neutral',
    text: {
      en: 'Loosen anything tight around your neck or waist, and let your shoulders drop a little.',
      bn: 'গলা বা কোমরের কাছে টাইট কিছু থাকলে ঢিলা করে দিন, আর কাঁধ দুটো একটু নামিয়ে দিন।',
    },
  },
  {
    id: 'crisis-next-step',
    audioId: 'crisis_next_step',
    category: 'crisis',
    expression: 'concerned',
    text: {
      en: "Let's take just the next small step together: call 999, call Kaan Pete Roi at 09612-119911 between 3 in the afternoon and 3 at night, or message one trusted person. Which one feels possible?",
      bn: 'শুধু পরের ছোট্ট ধাপটা একসঙ্গে নিই: ৯৯৯-এ কল, বিকেল ৩টা থেকে রাত ৩টার মধ্যে কান পেতে রই 09612-119911-এ কল, অথবা বিশ্বাসের একজনকে মেসেজ। কোনটা সম্ভব মনে হচ্ছে?',
    },
  },
  {
    id: 'closing-through',
    audioId: 'closing_01',
    category: 'closing',
    expression: 'smile',
    text: {
      en: 'You got through that. However it felt, you stayed and did the steps — that counts.',
      bn: 'আপনি এটা পার করেছেন। যেমনই লেগে থাকুক, আপনি থেকেছেন আর ধাপগুলো করেছেন — এটাই বড় কথা।',
    },
  },
  {
    id: 'closing-trusted',
    audioId: 'closing_03',
    category: 'closing',
    expression: 'smile',
    text: {
      en: "Consider telling a trusted person how today felt. You don't have to carry it silently.",
      bn: 'আজ কেমন লেগেছে, বিশ্বাসের কাউকে বলার কথা ভাবুন। চুপচাপ বয়ে বেড়াতে হবে না।',
    },
  },
  {
    id: 'closing-here',
    audioId: 'closing_05',
    category: 'closing',
    expression: 'smile',
    text: {
      en: "You can open the app again whenever you need the steps. Take care of yourself today.",
      bn: 'ধাপগুলো দরকার হলে আবার অ্যাপ খুলতে পারবেন। আজ নিজের যত্ন নিন।',
    },
  },
  {
    id: 'closing-check',
    audioId: 'closing_06',
    category: 'closing',
    expression: 'neutral',
    text: {
      en: 'Before you go — how are you feeling now, compared to when we started?',
      bn: 'যাওয়ার আগে — শুরুতে যেমন লাগছিল, তার তুলনায় এখন কেমন লাগছে?',
    },
  },
  {
    id: 'offline-back-online',
    audioId: 'offline_back_online',
    category: 'offline',
    expression: 'smile',
    text: {
      en: "You're back online. We can talk freely again whenever you're ready.",
      bn: 'আপনি আবার অনলাইনে এসেছেন। প্রস্তুত হলেই আবার খোলামেলা কথা বলতে পারি।',
    },
  },
  {
    id: 'mic-ask',
    audioId: 'mic_ask',
    category: 'system',
    expression: 'neutral',
    text: {
      en: "If you'd like to talk instead of type, tap the microphone and allow permission. I only listen while you hold or tap to talk — never in the background.",
      bn: 'টাইপের বদলে কথা বলতে চাইলে মাইক্রোফোনে ট্যাপ করে অনুমতি দিন। আপনি কথা বলার জন্য চাপ দিলেই শুধু শুনি — পেছনে কখনোই নয়।',
    },
  },
  {
    id: 'mic-privacy',
    audioId: 'mic_privacy',
    category: 'system',
    expression: 'neutral',
    text: {
      en: "Your voice is turned into text so I can understand you. Raw audio isn't saved in this app. On some browsers, speech recognition is processed by the browser provider — you can always type instead.",
      bn: 'আপনার কথা বোঝার জন্য কণ্ঠকে লেখায় বদলানো হয়। এই অ্যাপে কাঁচা অডিও সংরক্ষণ করা হয় না। কিছু ব্রাউজারে স্পিচ রিকগনিশন ব্রাউজার প্রদানকারী প্রসেস করে — চাইলে সবসময় টাইপও করতে পারেন।',
    },
  },
  {
    id: 'mic-denied',
    audioId: 'mic_denied',
    category: 'system',
    expression: 'neutral',
    text: {
      en: 'No problem — microphone is off. We can type instead, and everything else works the same.',
      bn: 'কোনো সমস্যা নেই — মাইক্রোফোন বন্ধ আছে। আমরা টাইপ করেই কথা বলতে পারি, বাকি সব একইভাবে চলবে।',
    },
  },
  {
    id: 'mic-not-heard',
    audioId: 'mic_not_heard',
    category: 'system',
    expression: 'neutral',
    text: {
      en: "Sorry, I didn't catch that. Could you say it again a little closer to the phone, or type it?",
      bn: 'দুঃখিত, শুনতে পাইনি। ফোনের একটু কাছে এসে আবার বলবেন, নাকি টাইপ করে দেবেন?',
    },
  },
  {
    id: 'switch-to-joya',
    audioId: 'switch_to_joya',
    category: 'system',
    expression: 'smile',
    text: {
      en: 'Hi, Joya here now. Same app, same calming steps — just a different companion. Shall we continue?',
      bn: 'হাই, এখন জয়া এসেছি। একই অ্যাপ, একই শান্ত হওয়ার ধাপ — শুধু সঙ্গীটা আলাদা। আমরা চালিয়ে যাই?',
    },
  },
  {
    id: 'switch-to-joy',
    audioId: 'switch_to_joy',
    category: 'system',
    expression: 'smile',
    text: {
      en: 'Hi, Joy here now. Same app, same calming steps — just a different companion. Shall we continue?',
      bn: 'হাই, এখন জয় এসেছি। একই অ্যাপ, একই শান্ত হওয়ার ধাপ — শুধু সঙ্গীটা আলাদা। আমরা চালিয়ে যাই?',
    },
  },
  {
    id: 'switch-language-bn',
    audioId: 'switch_language_bn',
    category: 'system',
    expression: 'smile',
    text: {
      en: "Okay, I'll speak in Bangla now.",
      bn: 'ঠিক আছে, এখন থেকে বাংলায় কথা বলব।',
    },
  },
  {
    id: 'switch-language-en',
    audioId: 'switch_language_en',
    category: 'system',
    expression: 'smile',
    text: {
      en: "Okay, I'll speak in English now.",
      bn: 'ঠিক আছে, এখন থেকে ইংরেজিতে কথা বলব।',
    },
  },
  {
    id: 'switch-anytime',
    audioId: 'switch_anytime',
    category: 'system',
    expression: 'neutral',
    text: {
      en: 'You can switch between Joya and Joy, or between English and Bangla, anytime in settings — whatever feels most comfortable.',
      bn: 'সেটিংস থেকে যেকোনো সময় জয়া আর জয়ের মধ্যে, বা ইংরেজি আর বাংলার মধ্যে বদলাতে পারেন — যেটা সবচেয়ে আরাম লাগে।',
    },
  },
];

export const CATEGORY_LABELS: Record<
  ScriptCategory,
  Record<CompanionLang, string>
> = {
  welcome: { en: 'Welcome', bn: 'স্বাগতম' },
  friend: { en: 'Talk a while', bn: 'একটু গল্প করি' },
  'panic-guide': { en: 'Panic guide', bn: 'প্যানিক গাইড' },
  breathing: { en: 'Breathe with me', bn: 'আমার সঙ্গে শ্বাস নিন' },
  grounding: { en: 'Grounding 5-4-3-2-1', bn: 'গ্রাউন্ডিং ৫-৪-৩-২-১' },
  medical: { en: 'Medical warning', bn: 'চিকিৎসা সতর্কতা' },
  crisis: { en: 'If you need urgent help', bn: 'জরুরি সাহায্য লাগলে' },
  closing: { en: 'Stay a while', bn: 'কিছুক্ষণ থাকুন' },
  offline: { en: 'Offline', bn: 'অফলাইন' },
  system: { en: 'App & settings', bn: 'অ্যাপ ও সেটিংস' },
};

export function lineText(
  line: ScriptLine,
  lang: CompanionLang,
  companion: CompanionId,
): string {
  const name =
    companion === 'joya'
      ? lang === 'bn'
        ? 'জয়া'
        : 'Joya'
      : lang === 'bn'
        ? 'জয়'
        : 'Joy';
  return line.text[lang].replace('{name}', name);
}
