/**
 * First-use AI consent copy (EN/BN). Nothing is pre-sent before the
 * person answers; choosing "on this device" keeps every friend reply
 * local. Fixed crisis/medical/panic scripts never leave the device
 * either way.
 */
import type { CompanionLang } from './companionTypes';

export interface AiConsentCopy {
  title: string;
  body: string;
  accept: string;
  decline: string;
  note: string;
}

export const AI_CONSENT_COPY: Record<CompanionLang, AiConsentCopy> = {
  en: {
    title: 'Before I answer — where your words go',
    body: 'To write a reply, this app can send your message, the last 12 messages, short notes about what you have mentioned in this chat (like body sensations or steps you tried), the reply language, and short excerpts from this app’s library to free AI services (LLM7 or Pollinations). Before anything is sent, this device removes personal details it recognises, such as phone numbers, emails, exact addresses and codes — a best effort, not a guarantee, so please avoid sharing sensitive details. Your account, journal and companion settings are not sent. Crisis, medical and calming scripts are fixed on this device and are never sent, and those chats are left out of later history.',
    accept: 'Use free AI replies',
    decline: 'Keep replies on this device',
    note: 'You can change this any time in controls. On-device replies still work fully without internet.',
  },
  bn: {
    title: 'উত্তর দেওয়ার আগে — আপনার কথা কোথায় যায়',
    body: 'উত্তর লেখার জন্য এই অ্যাপ আপনার বার্তা, শেষ ১২টি বার্তা, এই চ্যাটে আপনি যা উল্লেখ করেছেন তার ছোট নোট (যেমন শরীরের অনুভূতি বা চেষ্টা করা ধাপ), উত্তরের ভাষা, আর এই অ্যাপের লাইব্রেরির ছোট অংশ ফ্রি এআই সেবার (LLM7 বা Pollinations) কাছে পাঠাতে পারে। কিছু পাঠানোর আগে এই ডিভাইস চেনা ব্যক্তিগত তথ্য সরিয়ে দেয়, যেমন ফোন নম্বর, ইমেইল, সঠিক ঠিকানা আর কোড — এটি সর্বোচ্চ চেষ্টা, নিশ্চয়তা নয়, তাই সংবেদনশীল তথ্য না দেওয়াই ভালো। আপনার অ্যাকাউন্ট, জার্নাল আর সঙ্গীর সেটিংস পাঠানো হয় না। সংকট, চিকিৎসা-জরুরি আর শান্ত করার স্ক্রিপ্ট এই ডিভাইসেই নির্দিষ্ট থাকে, কখনো পাঠানো হয় না, আর সেই কথোপকথন পরের ইতিহাস থেকেও বাদ থাকে।',
    accept: 'ফ্রি এআই উত্তর ব্যবহার করুন',
    decline: 'উত্তর এই ডিভাইসেই রাখুন',
    note: 'নিয়ন্ত্রণ থেকে যেকোনো সময় বদলাতে পারেন। ইন্টারনেট ছাড়াও ডিভাইসের উত্তর পুরোপুরি কাজ করে।',
  },
};
