/**
 * Curated reflection cards for the Hindu, Christian, and
 * secular/agnostic paths of the Faith Corner chooser (#350).
 *
 * Content rules (same spirit as data/faith.ts):
 * - Respectful summaries of well-known practices and themes only.
 * - NO scripture quotations, invented or otherwise, and no preaching.
 *   Where a text is mentioned, the card points the reader to their
 *   own copy / a trusted translation or teacher, and attributes the
 *   theme generically ("many Hindus…", "many Christians…").
 * - Offered as a faith or reflection practice, never as medical
 *   treatment, and only shown after the user self-selects the path.
 * - Every string exists in English and Bangla (আপনি register).
 */
import type { FaithChoice } from '../lib/faithChoice';

export interface FaithPathCard {
  id: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  practiceEn: string;
  practiceBn: string;
  sourceEn: string;
  sourceBn: string;
}

export interface FaithPathContent {
  choice: Exclude<FaithChoice, 'islam'>;
  headingEn: string;
  headingBn: string;
  introEn: string;
  introBn: string;
  cards: FaithPathCard[];
}

export const FAITH_PATHS: Record<
  Exclude<FaithChoice, 'islam'>,
  FaithPathContent
> = {
  hinduism: {
    choice: 'hinduism',
    headingEn: 'Hindu reflections',
    headingBn: 'হিন্দু ধর্মের ভাবনা',
    introEn:
      'Gentle summaries of familiar Hindu practices, shown because you chose this path. They are offered as a faith practice, not as medical treatment. Traditions vary by family and region — follow the way you were taught, and skip anything that does not fit.',
    introBn:
      'পরিচিত হিন্দু অনুশীলনের সহজ সারসংক্ষেপ, আপনি এই পথটি বেছে নিয়েছেন বলেই দেখানো হচ্ছে। এগুলো ধর্মীয় অনুশীলন হিসেবে দেওয়া, চিকিৎসা হিসেবে নয়। পরিবার ও অঞ্চলভেদে রীতি আলাদা হয় — আপনি যেভাবে শিখেছেন সেভাবেই করুন, যা মানায় না তা বাদ দিন।',
    cards: [
      {
        id: 'quiet-sitting',
        titleEn: 'Sitting quietly (dhyana)',
        titleBn: 'চুপচাপ বসা (ধ্যান)',
        bodyEn:
          'Many Hindus begin the day or end it with a few quiet minutes of sitting, attention resting on the breath or on a familiar image of the divine. The aim described in yoga traditions is steadiness of mind, not forcing the mind empty.',
        bodyBn:
          'অনেক হিন্দু দিনের শুরুতে বা শেষে কয়েক মিনিট চুপচাপ বসেন, মন থাকে শ্বাসের দিকে বা ঈশ্বরের পরিচিত রূপের দিকে। যোগ ঐতিহ্যে এর লক্ষ্য মনের স্থিরতা, মন জোর করে খালি করা নয়।',
        practiceEn:
          'Sit comfortably for two minutes. Breathe slowly and let each out-breath be a little longer. When thoughts wander, gently return to the breath — wandering and returning is the practice.',
        practiceBn:
          'আরাম করে দুই মিনিট বসুন। ধীরে শ্বাস নিন, ছাড়ার শ্বাসটা একটু লম্বা রাখুন। মন অন্যদিকে গেলে আস্তে শ্বাসে ফিরিয়ে আনুন — মন যাওয়া আর ফিরিয়ে আনাটাই অনুশীলন।',
        sourceEn:
          'A widely practised form of meditation in Hindu and yoga traditions.',
        sourceBn: 'হিন্দু ও যোগ ঐতিহ্যে বহুল প্রচলিত ধ্যানের একটি রূপ।',
      },
      {
        id: 'familiar-mantra',
        titleEn: 'A familiar name or mantra (japa)',
        titleBn: 'পরিচিত নাম বা মন্ত্র (জপ)',
        bodyEn:
          'Repeating a familiar divine name or a mantra learned from family or a teacher — japa — is a common way many Hindus steady themselves. This app does not supply mantra text; use only words you already know and trust.',
        bodyBn:
          'পরিবার বা গুরুর কাছে শেখা পরিচিত ঈশ্বরের নাম বা মন্ত্র বারবার বলা — জপ — অনেক হিন্দুর নিজেকে স্থির করার পরিচিত উপায়। এই অ্যাপ কোনো মন্ত্রের লেখা দেয় না; শুধু আপনার জানা ও বিশ্বাসের শব্দই ব্যবহার করুন।',
        practiceEn:
          'With a mala or your fingers if you use them, repeat your familiar name quietly for a few minutes, at the pace of your breathing. Stop whenever you wish; there is no count you must reach.',
        practiceBn:
          'মালা বা আঙুল ব্যবহার করলে তা দিয়ে, শ্বাসের ছন্দে কয়েক মিনিট আস্তে আপনার পরিচিত নামটি বলুন। যখন ইচ্ছা থামুন; নির্দিষ্ট সংখ্যায় পৌঁছাতেই হবে এমন নয়।',
        sourceEn:
          'Japa is described across Hindu devotional (bhakti) traditions.',
        sourceBn: 'ভক্তি ঐতিহ্যজুড়ে জপের বর্ণনা পাওয়া যায়।',
      },
      {
        id: 'light-and-gratitude',
        titleEn: 'Light, prayer, and gratitude at home',
        titleBn: 'ঘরে প্রদীপ, প্রার্থনা ও কৃতজ্ঞতা',
        bodyEn:
          'Lighting a lamp or incense at a home shrine and offering a short prayer of gratitude is an everyday practice in many Hindu homes. Evening aarti, at home or in a temple, gathers the day into a few minutes of light and song.',
        bodyBn:
          'ঘরের পূজার জায়গায় প্রদীপ বা ধূপ জ্বালিয়ে ছোট করে কৃতজ্ঞতার প্রার্থনা করা অনেক হিন্দু ঘরের প্রতিদিনের অভ্যাস। সন্ধ্যার আরতি, ঘরে হোক বা মন্দিরে, দিনটাকে কয়েক মিনিটের আলো আর গানে গুছিয়ে দেয়।',
        practiceEn:
          'If it is your custom and it is safe, light a lamp or simply sit where you usually pray. Name one thing from today you are grateful for, in your own words.',
        practiceBn:
          'এটি আপনার রীতি হলে এবং নিরাপদ হলে প্রদীপ জ্বালান, অথবা যেখানে সাধারণত প্রার্থনা করেন সেখানে বসুন। নিজের ভাষায় আজকের একটি কৃতজ্ঞতার কথা বলুন।',
        sourceEn: 'A common household practice across many Hindu traditions.',
        sourceBn: 'অনেক হিন্দু ঐতিহ্যে প্রচলিত ঘরোয়া অনুশীলন।',
      },
      {
        id: 'reading-and-seva',
        titleEn: 'Reading a familiar passage, and seva',
        titleBn: 'পরিচিত অংশ পড়া, আর সেবা',
        bodyEn:
          'Many Hindus read a short passage from a text they trust, such as the Bhagavad Gita or the Upanishads, in a translation they know. A theme often drawn from the Gita is doing one’s duty steadily without clinging to the outcome. Seva — unselfish service to others — is another widely valued practice.',
        bodyBn:
          'অনেক হিন্দু বিশ্বাসের কোনো গ্রন্থ থেকে ছোট একটি অংশ পড়েন, যেমন ভগবদ্গীতা বা উপনিষদ, নিজের পরিচিত অনুবাদে। গীতা থেকে প্রায়ই যে ভাবনাটি নেওয়া হয় তা হলো ফলের প্রতি আসক্তি না রেখে স্থিরভাবে নিজের কর্তব্য করা। সেবা — অন্যের জন্য নিঃস্বার্থ কাজ — আরেকটি বহুল মূল্যবান অনুশীলন।',
        practiceEn:
          'Read a few lines from your own copy, slowly, then sit with one idea for a minute. Or do one small act of seva today: help someone with a tiny task, expecting nothing back.',
        practiceBn:
          'নিজের বই থেকে কয়েক লাইন ধীরে পড়ুন, তারপর একটি ভাবনা নিয়ে এক মিনিট বসুন। অথবা আজ ছোট একটি সেবা করুন: বিনিময়ে কিছু না চেয়ে কারো ছোট একটি কাজে সাহায্য করুন।',
        sourceEn:
          'Themes summarised generically; read the text itself in a translation you trust, or with a teacher.',
        sourceBn:
          'ভাবনাগুলো সাধারণভাবে সারসংক্ষেপ করা; মূল লেখাটি আপনার বিশ্বাসের অনুবাদে বা গুরুর সঙ্গে পড়ুন।',
      },
    ],
  },
  christianity: {
    choice: 'christianity',
    headingEn: 'Christian reflections',
    headingBn: 'খ্রিস্টধর্মের ভাবনা',
    introEn:
      'Gentle summaries of familiar Christian practices, shown because you chose this path. They are offered as a faith practice, not as medical treatment. Churches and traditions differ — follow the way you were taught, and skip anything that does not fit.',
    introBn:
      'পরিচিত খ্রিস্টীয় অনুশীলনের সহজ সারসংক্ষেপ, আপনি এই পথটি বেছে নিয়েছেন বলেই দেখানো হচ্ছে। এগুলো ধর্মীয় অনুশীলন হিসেবে দেওয়া, চিকিৎসা হিসেবে নয়। গির্জা ও ঐতিহ্যভেদে রীতি আলাদা হয় — আপনি যেভাবে শিখেছেন সেভাবেই করুন, যা মানায় না তা বাদ দিন।',
    cards: [
      {
        id: 'prayer-own-words',
        titleEn: 'Prayer in your own words',
        titleBn: 'নিজের ভাষায় প্রার্থনা',
        bodyEn:
          'Many Christians pray simply, in their own words — giving thanks, asking for help, or honestly saying that things are hard. In the Psalms and across Christian tradition, lament (telling God plainly about sorrow and fear) sits alongside praise; you do not have to sound strong to pray.',
        bodyBn:
          'অনেক খ্রিস্টান সহজভাবে, নিজের ভাষায় প্রার্থনা করেন — ধন্যবাদ জানিয়ে, সাহায্য চেয়ে, বা সত্যি করে বলে যে সময়টা কঠিন। গীতসংহিতায় এবং খ্রিস্টীয় ঐতিহ্যজুড়ে প্রশংসার পাশাপাশি বিলাপও আছে, অর্থাৎ দুঃখ ও ভয়ের কথা ঈশ্বরকে খুলে বলা; প্রার্থনার জন্য শক্ত শোনাতেই হবে এমন নয়।',
        practiceEn:
          'Take two quiet minutes. Say one honest sentence about how today feels, one thing you are grateful for, and one thing you need help with — silently or aloud, as you prefer.',
        practiceBn:
          'দুই মিনিট চুপচাপ নিন। আজ কেমন লাগছে তা এক বাক্যে সত্যি করে বলুন, একটি কৃতজ্ঞতার কথা বলুন, আর যেখানে সাহায্য দরকার তার একটি কথা বলুন — মনে মনে বা মুখে, যেভাবে আপনার ভালো লাগে।',
        sourceEn:
          'Prayer and lament are central practices across Christian traditions.',
        sourceBn: 'প্রার্থনা ও বিলাপ খ্রিস্টীয় ঐতিহ্যজুড়ে কেন্দ্রীয় অনুশীলন।',
      },
      {
        id: 'psalm-reading',
        titleEn: 'Reading a psalm slowly',
        titleBn: 'ধীরে একটি গীত পড়া',
        bodyEn:
          'The Psalms have been prayed and sung by Christians for centuries, including psalms of fear, grief, trust, and thanks. This app does not quote Bible text; read from your own Bible or a translation you trust.',
        bodyBn:
          'গীতসংহিতার গীতগুলো শতাব্দী ধরে খ্রিস্টানরা প্রার্থনা ও গানে ব্যবহার করে আসছেন — ভয়, শোক, আস্থা ও ধন্যবাদের গীতসহ। এই অ্যাপ বাইবেলের লেখা উদ্ধৃত করে না; নিজের বাইবেল বা বিশ্বাসের অনুবাদ থেকে পড়ুন।',
        practiceEn:
          'Choose a psalm you already know, or one your church uses. Read a few verses slowly, pause on one line that stays with you, and sit quietly for a minute.',
        practiceBn:
          'আপনার জানা একটি গীত বেছে নিন, বা আপনার গির্জায় ব্যবহৃত একটি। কয়েকটি পদ ধীরে পড়ুন, যে লাইনটি মনে থাকে সেখানে থামুন, আর এক মিনিট চুপচাপ বসুন।',
        sourceEn:
          'Psalm reading is a long-standing practice in Christian prayer.',
        sourceBn: 'গীত পড়া খ্রিস্টীয় প্রার্থনার দীর্ঘদিনের অনুশীলন।',
      },
      {
        id: 'hymn-and-worship',
        titleEn: 'A hymn or worship song',
        titleBn: 'একটি স্তোত্র বা উপাসনার গান',
        bodyEn:
          'Singing hymns and worship songs, alone or with a congregation, is a familiar way many Christians pray when words of their own are hard to find. Listening quietly counts too.',
        bodyBn:
          'স্তোত্র ও উপাসনার গান গাওয়া, একা হোক বা মণ্ডলীর সঙ্গে, অনেক খ্রিস্টানের পরিচিত প্রার্থনার উপায়, বিশেষ করে যখন নিজের কথা খুঁজে পাওয়া কঠিন। চুপচাপ শোনাও এর মধ্যেই পড়ে।',
        practiceEn:
          'Play or sing one hymn or worship song you know well. Follow the words slowly and breathe with the phrases; there is nothing to perform.',
        practiceBn:
          'আপনার ভালো জানা একটি স্তোত্র বা উপাসনার গান চালান বা গান। কথাগুলো ধীরে অনুসরণ করুন, বাক্যের ছন্দে শ্বাস নিন; দেখানোর কিছু নেই।',
        sourceEn: 'Hymn-singing is common across most Christian traditions.',
        sourceBn: 'বেশিরভাগ খ্রিস্টীয় ঐতিহ্যে স্তোত্র গাওয়া প্রচলিত।',
      },
      {
        id: 'community',
        titleEn: 'Not carrying it alone: community',
        titleBn: 'একা বয়ে না বেড়ানো: সম্প্রদায়',
        bodyEn:
          'Christian life is usually lived in community — a church, a small group, a pastor or priest, or trusted fellow believers who pray for one another. Asking for prayer or company is a normal part of that life, not a failure of faith.',
        bodyBn:
          'খ্রিস্টীয় জীবন সাধারণত সম্প্রদায়ে কাটে — গির্জা, ছোট দল, পালক বা যাজক, বা বিশ্বস্ত সহবিশ্বাসী যারা একে অন্যের জন্য প্রার্থনা করেন। প্রার্থনা বা সঙ্গ চাওয়া এই জীবনের স্বাভাবিক অংশ, বিশ্বাসের ব্যর্থতা নয়।',
        practiceEn:
          'If you have a trusted person from your church or community, consider one short message: that today is hard, and you would value their prayer or a brief call.',
        practiceBn:
          'গির্জা বা সম্প্রদায়ের বিশ্বস্ত কেউ থাকলে ছোট একটি মেসেজের কথা ভাবুন: আজকের দিনটা কঠিন, আর তাঁর প্রার্থনা বা ছোট একটি কল আপনার কাছে মূল্যবান হবে।',
        sourceEn:
          'Mutual prayer and care are practised across Christian communities.',
        sourceBn: 'পারস্পরিক প্রার্থনা ও যত্ন খ্রিস্টীয় সম্প্রদায়জুড়ে প্রচলিত।',
      },
    ],
  },
  secular: {
    choice: 'secular',
    headingEn: 'Secular / agnostic reflections',
    headingBn: 'ধর্মনিরপেক্ষ / অজ্ঞেয়বাদী ভাবনা',
    introEn:
      'Reflection without religious content, shown because you chose this path. Nature, breathing, writing, and small kind actions — offered as everyday support, not as medical treatment. Skip anything that does not fit; you can change or clear this choice at any time.',
    introBn:
      'ধর্মীয় বিষয়বস্তু ছাড়া ভাবনা, আপনি এই পথটি বেছে নিয়েছেন বলেই দেখানো হচ্ছে। প্রকৃতি, শ্বাস, লেখা আর ছোট সদয় কাজ — প্রতিদিনের সহায়তা হিসেবে দেওয়া, চিকিৎসা হিসেবে নয়। যা মানায় না তা বাদ দিন; এই পছন্দ যেকোনো সময় বদলাতে বা মুছে দিতে পারেন।',
    cards: [
      {
        id: 'nature-noticing',
        titleEn: 'Noticing the natural world',
        titleBn: 'প্রকৃতির দিকে মন দেওয়া',
        bodyEn:
          'Stepping outside, or looking out of a window, and deliberately noticing sky, trees, rain, or birdsong is a simple way many people feel part of something larger than the current worry — no belief required.',
        bodyBn:
          'বাইরে বেরিয়ে, বা জানালা দিয়ে তাকিয়ে, ইচ্ছে করে আকাশ, গাছ, বৃষ্টি বা পাখির ডাক লক্ষ্য করা অনেকের কাছে বর্তমান দুশ্চিন্তার চেয়ে বড় কিছুর অংশ অনুভব করার সহজ উপায় — কোনো বিশ্বাসের দরকার নেই।',
        practiceEn:
          'For two minutes, name five things you can see, four you can hear, and one thing that is quietly continuing — a tree, the sky, traffic, rain.',
        practiceBn:
          'দুই মিনিট ধরে দেখতে পাওয়া পাঁচটি জিনিস, শুনতে পাওয়া চারটি শব্দ, আর চুপচাপ চলতে থাকা একটি জিনিসের নাম বলুন — একটি গাছ, আকাশ, যানবাহন, বৃষ্টি।',
        sourceEn:
          'A grounding-style attention practice, without religious framing.',
        sourceBn: 'ধর্মীয় কাঠামো ছাড়া মনোযোগের একটি গ্রাউন্ডিং অনুশীলন।',
      },
      {
        id: 'breathing-pause',
        titleEn: 'A breathing pause',
        titleBn: 'শ্বাসের বিরতি',
        bodyEn:
          'Slow breathing with a longer out-breath is used in many secular relaxation and therapy settings to settle the body’s alarm response. It is a physical practice, not a spiritual one.',
        bodyBn:
          'লম্বা শ্বাস ছাড়াসহ ধীর শ্বাস অনেক ধর্মনিরপেক্ষ শিথিলকরণ ও থেরাপি পরিবেশে শরীরের সতর্ক প্রতিক্রিয়া শান্ত করতে ব্যবহৃত হয়। এটি শারীরিক অনুশীলন, আধ্যাত্মিক নয়।',
        practiceEn:
          'Breathe in gently for 4 counts and out for 6, five times. Let your shoulders drop on each out-breath. Stop if it feels uncomfortable and breathe normally.',
        practiceBn:
          '৪ গুনে আস্তে শ্বাস নিন, ৬ গুনে ছাড়ুন, পাঁচবার। প্রতিবার শ্বাস ছাড়ার সময় কাঁধ নামিয়ে দিন। অস্বস্তি লাগলে থামুন এবং স্বাভাবিকভাবে শ্বাস নিন।',
        sourceEn: 'Slow-paced breathing as used in relaxation training.',
        sourceBn: 'শিথিলকরণ প্রশিক্ষণে ব্যবহৃত ধীর শ্বাস।',
      },
      {
        id: 'reflection-writing',
        titleEn: 'Writing it down, honestly',
        titleBn: 'সত্যি করে লিখে ফেলা',
        bodyEn:
          'Writing a few honest lines about what is hard, what helped before, and what matters to you can make a crowded mind feel a little more ordered. Many people use journals, letters they never send, or the reflection notes below.',
        bodyBn:
          'কী কঠিন, আগে কী কাজে লেগেছে, আর আপনার কাছে কী গুরুত্বপূর্ণ — এ নিয়ে কয়েক লাইন সত্যি করে লিখলে ভিড় করা মন একটু গোছানো লাগতে পারে। অনেকে ডায়েরি, না-পাঠানো চিঠি, বা নিচের ভাবনার নোট ব্যবহার করেন।',
        practiceEn:
          'Write three lines: what is heavy today, one thing that has helped before, and one small thing that fits what you value. Grammar does not matter.',
        practiceBn:
          'তিন লাইন লিখুন: আজ কী ভারী লাগছে, আগে কাজে লেগেছে এমন একটি জিনিস, আর আপনার মূল্যবোধের সঙ্গে মেলে এমন একটি ছোট কাজ। ব্যাকরণের দরকার নেই।',
        sourceEn: 'Expressive writing as a general self-reflection practice.',
        sourceBn: 'সাধারণ আত্ম-ভাবনার অনুশীলন হিসেবে মনের কথা লেখা।',
      },
      {
        id: 'values-small-action',
        titleEn: 'One small action that fits your values',
        titleBn: 'আপনার মূল্যবোধের সঙ্গে মেলা একটি ছোট কাজ',
        bodyEn:
          'Acting on what you care about — kindness, honesty, learning, looking after people or places — can steady a day even when feelings do not cooperate. The action can be tiny; the direction is what counts.',
        bodyBn:
          'আপনি যার যত্ন নেন তার ওপর কাজ করা — সদয়তা, সততা, শেখা, মানুষ বা জায়গার দেখাশোনা — অনুভূতি সঙ্গ না দিলেও দিনটাকে স্থির করতে পারে। কাজটা ছোট হলেও চলবে; দিকটাই আসল।',
        practiceEn:
          'Pick one two-minute action: message someone kindly, tidy one small corner, water a plant, or read one page of something you value.',
        practiceBn:
          'দুই মিনিটের একটি কাজ বেছে নিন: কাউকে সদয় মেসেজ পাঠান, ছোট একটি কোণ গোছান, একটি গাছে পানি দিন, বা মূল্যবান কিছুর এক পৃষ্ঠা পড়ুন।',
        sourceEn:
          'Values-based small steps, as used in secular wellbeing practice.',
        sourceBn: 'ধর্মনিরপেক্ষ সুস্থতা অনুশীলনে ব্যবহৃত মূল্যবোধভিত্তিক ছোট পদক্ষেপ।',
      },
    ],
  },
};
