/** Daily small-step rotation for the dashboard. Wording stays easy-breath safe. */
export interface SmallStep {
  en: string;
  bn: string;
}

export const SMALL_STEP_ITEMS: SmallStep[] = [
  {
    en: 'Step outside for 5 minutes and notice three sounds.',
    bn: '৫ মিনিটের জন্য বাইরে যান এবং তিনটি শব্দ লক্ষ করুন।',
  },
  {
    en: 'Open Notes → Quick Check-in and tap just how you feel.',
    bn: 'নোট → দ্রুত চেক-ইন খুলুন এবং শুধু কেমন লাগছে তা ট্যাপ করুন।',
  },
  {
    en: 'Do one 4–6 breathing round (in 4, out 6).',
    bn: 'একবার 4–6 শ্বাসের রাউন্ড করুন (4-এ শ্বাস নিন, 6-এ ছাড়ুন)।',
  },
  {
    en: 'Text one person you trust, just to say hello.',
    bn: 'বিশ্বস্ত একজনকে শুধু হ্যালো বলতে মেসেজ করুন।',
  },
  {
    en: 'Tidy one small surface — a little order calms the mind.',
    bn: 'একটি ছোট জায়গা গুছিয়ে ফেলুন — একটু গোছানো মনকে শান্ত করে।',
  },
  {
    en: 'Drink a full glass of water, slowly and mindfully.',
    bn: 'ধীরে, মন দিয়ে এক গ্লাস পানি পান করুন।',
  },
  {
    en: 'Take a 10-minute walk without headphones.',
    bn: 'হেডফোন ছাড়া ১০ মিনিট হাঁটুন।',
  },
  {
    en: 'Play 1 minute of Ripple Tap in Calm space to release tension.',
    bn: 'টেনশন কমাতে শান্ত জায়গায় ১ মিনিট Ripple Tap খেলুন।',
  },
  {
    en: 'Open a window and take three easy, natural breaths of fresh air.',
    bn: 'একটি জানালা খুলুন এবং তাজা বাতাসে তিনবার সহজ, স্বাভাবিক শ্বাস নিন।',
  },
  {
    en: 'Unclench your jaw and drop your shoulders.',
    bn: 'চোয়ালের চাপ ছাড়ুন এবং কাঁধ নামিয়ে দিন।',
  },
  {
    en: 'Splash cool water on your face or hold something cold.',
    bn: 'মুখে ঠান্ডা পানি ছিটান বা ঠান্ডা কিছু হাতে ধরুন।',
  },
  {
    en: 'Name five colours you can see right now.',
    bn: 'এখন দেখতে পাচ্ছেন এমন পাঁচটি রঙের নাম বলুন।',
  },
  {
    en: 'Stretch your arms overhead for ten seconds.',
    bn: 'দশ সেকেন্ড মাথার ওপর হাত তুলে টানটান করুন।',
  },
  {
    en: 'Make a warm drink and hold the cup with both hands.',
    bn: 'একটি গরম পানীয় বানান এবং দুই হাতে কাপটি ধরুন।',
  },
  {
    en: 'Write one honest line about today, then close the note.',
    bn: 'আজকের দিন নিয়ে সৎ এক লাইন লিখুন, তারপর নোটটি বন্ধ করুন।',
  },
  {
    en: 'Step to a doorway and feel both feet on the floor.',
    bn: 'দরজার কাছে দাঁড়ান এবং মেঝেতে দুই পায়ের অনুভূতি লক্ষ করুন।',
  },
  {
    en: 'Listen to one favourite song from start to finish.',
    bn: 'প্রিয় একটি গান শুরু থেকে শেষ পর্যন্ত শুনুন।',
  },
  {
    en: 'Put your phone down for five minutes and look out a window.',
    bn: 'পাঁচ মিনিটের জন্য ফোনটি রেখে জানালা দিয়ে বাইরে তাকান।',
  },
];

/** English wordings (unchanged) for callers that only need the text. */
export const SMALL_STEPS: string[] = SMALL_STEP_ITEMS.map((step) => step.en);
