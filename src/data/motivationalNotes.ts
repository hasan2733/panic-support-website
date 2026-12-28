/**
 * General motivational notes for anyone having a hard moment.
 *
 * These are original, non-religious notes written for this app covering
 * panic recovery, anxious overwhelm, and low-energy depression days.
 */
export type MotivationTone = 'gentle' | 'practical' | 'hopeful';

export interface MotivationalNote {
  readonly id: string;
  readonly label: string;
  readonly labelBn?: string;
  readonly text: string;
  readonly textBn?: string;
  readonly tone: MotivationTone;
}

/** Bangla label/text when in Bangla mode; admin-added notes may not
    have Bangla yet, so those fall back to their original text. */
export function motivationalNoteLabel(
  note: { label: string; labelBn?: string },
  language: string,
): string {
  return language === 'bn' ? (note.labelBn ?? note.label) : note.label;
}

export function motivationalNoteText(
  note: { text: string; textBn?: string },
  language: string,
): string {
  return language === 'bn' ? (note.textBn ?? note.text) : note.text;
}

export const MOTIVATIONAL_NOTES = [
  {
    id: 'one-minute',
    label: 'For this minute',
    labelBn: 'এই মিনিটের জন্য',
    text: 'This moment is hard, and you do not have to solve everything inside it. One slow breath and one small next step are enough for now.',
    textBn: 'এই মুহূর্তটা কঠিন, আর এর ভেতরেই সব সমাধান করতে হবে না। একটা ধীর শ্বাস আর একটা ছোট পরের ধাপই এখন যথেষ্ট।',
    tone: 'gentle',
  },
  {
    id: 'not-a-verdict',
    label: 'For a racing mind',
    labelBn: 'ছুটতে থাকা মনের জন্য',
    text: 'A difficult minute is only a minute. It is not a verdict on your whole life or on the person you are becoming.',
    textBn: 'একটা কঠিন মিনিট শুধুই একটা মিনিট। এটি আপনার পুরো জীবন বা আপনি যে মানুষ হয়ে উঠছেন, তার রায় নয়।',
    tone: 'hopeful',
  },
  {
    id: 'quiet-courage',
    label: 'For courage',
    labelBn: 'সাহসের জন্য',
    text: 'Courage can be quiet. Staying, breathing, and asking for support when you need it all count.',
    textBn: 'সাহস নীরবও হতে পারে। থেকে যাওয়া, শ্বাস নেওয়া, আর প্রয়োজনে সাহায্য চাওয়া — সবই গণনায় পড়ে।',
    tone: 'hopeful',
  },
  {
    id: 'rest',
    label: 'For rest',
    labelBn: 'বিশ্রামের জন্য',
    text: 'Rest is not quitting. Pausing to recover is part of how you keep going.',
    textBn: 'বিশ্রাম মানে হাল ছেড়ে দেওয়া নয়। সেরে ওঠার জন্য থামা, এগিয়ে চলারই অংশ।',
    tone: 'gentle',
  },
  {
    id: 'worth',
    label: 'For self-kindness',
    labelBn: 'নিজের প্রতি সদয় হওয়ার জন্য',
    text: 'Your worth is not measured by a productive day, a calm mind, or how well you hide that you are struggling.',
    textBn: 'আপনার মূল্য কোনো উৎপাদনশীল দিন, শান্ত মন, বা কষ্ট লুকিয়ে রাখার দক্ষতা দিয়ে মাপা হয় না।',
    tone: 'gentle',
  },
  {
    id: 'small-progress',
    label: 'For small progress',
    labelBn: 'ছোট অগ্রগতির জন্য',
    text: 'Progress can look ordinary: drinking some water, opening a window, sending one message, or writing down one honest line.',
    textBn: 'অগ্রগতি সাধারণও দেখাতে পারে: একটু পানি খাওয়া, জানালা খোলা, একটা বার্তা পাঠানো, বা এক লাইন সৎ কথা লিখে রাখা।',
    tone: 'practical',
  },
  {
    id: 'support',
    label: 'For support',
    labelBn: 'সহায়তার জন্য',
    text: 'You do not have to carry every heavy thought alone. Reaching toward a trusted person is a strong and sensible step.',
    textBn: 'প্রতিটি ভারী ভাবনা একা বইতে হবে না। বিশ্বস্ত কারো দিকে হাত বাড়ানো শক্ত ও বুদ্ধিমানের কাজ।',
    tone: 'practical',
  },
  {
    id: 'hope',
    label: 'For hope',
    labelBn: 'আশার জন্য',
    text: 'Feelings can feel permanent while they are loud, but they do change. Give the next hour a chance to be different from this one.',
    textBn: 'অনুভূতি জোরালো থাকলে স্থায়ী মনে হতে পারে, কিন্তু সেগুলো বদলায়। পরের ঘণ্টাটাকে এই ঘণ্টার চেয়ে আলাদা হওয়ার সুযোগ দিন।',
    tone: 'hopeful',
  },
  {
    id: 'low-energy',
    label: 'For heavy days',
    labelBn: 'ভারী দিনের জন্য',
    text: 'When depression drains your battery, surviving at 20% effort is still showing up. Shrink the task until it feels gentle.',
    textBn: 'মন খারাপ ব্যাটারি শেষ করে দিলে, ২০% শক্তিতে টিকে থাকাও হাজির থাকা। কাজটাকে এত ছোট করুন যাতে তা কোমল লাগে।',
    tone: 'gentle',
  },
  {
    id: 'body-alarm',
    label: 'For panic waves',
    labelBn: 'প্যানিকের ঢেউয়ের জন্য',
    text: 'A fast heartbeat or shaky hands can feel frightening. This note cannot tell what they mean; if symptoms are worrying, new, or severe, call 999 first or seek urgent care.',
    textBn: 'দ্রুত বুক ধড়ফড় বা হাত কাঁপা ভয়ংকর লাগতে পারে। এর মানে কী, তা এই নোট বলতে পারে না; উদ্বেগজনক, নতুন বা গুরুতর লক্ষণ থাকলে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।',
    tone: 'practical',
  },
  {
    id: 'no-perfection',
    label: 'For self-pressure',
    labelBn: 'নিজের ওপর চাপের জন্য',
    text: 'Anything worth doing for your healing is worth doing imperfectly — half a walk, two slow breaths, or one checked box.',
    textBn: 'সেরে ওঠার জন্য যা করা দরকার, তা অপূর্ণভাবে করাও মূল্যবান — আধা হাঁটা, দুটো ধীর শ্বাস, বা একটা টিক দেওয়া বাক্স।',
    tone: 'hopeful',
  },
  {
    id: 'reconnect',
    label: 'For connection',
    labelBn: 'যোগাযোগের জন্য',
    text: 'Even a two-word text to someone who cares breaks the isolation that anxiety and low mood feed on.',
    textBn: 'যত্ন করে এমন কাউকে দুই শব্দের বার্তাও উদ্বেগ আর মন খারাপ যে বিচ্ছিন্নতা খায়, তা ভাঙে।',
    tone: 'practical',
  },
  {
    id: 'slow-forward',
    label: 'For your own pace',
    labelBn: 'নিজের গতির জন্য',
    text: 'Slow is still forward. Healing does not have to look fast to be real.',
    textBn: 'ধীরে চলাও এগিয়ে চলা। সেরে ওঠা সত্যি হতে হলে দ্রুত দেখাতেই হবে না।',
    tone: 'gentle',
  },
  {
    id: 'quiet-ask',
    label: 'For asking for quiet',
    labelBn: 'নীরবতা চাওয়ার জন্য',
    text: 'Asking for a moment of quiet is a reasonable need, not a burden on anyone.',
    textBn: 'এক মুহূর্ত নীরবতা চাওয়া যুক্তিসংগত প্রয়োজন, কারো ওপর বোঝা নয়।',
    tone: 'gentle',
  },
  {
    id: 'today-not-plan',
    label: 'For unplanned days',
    labelBn: 'অপরিকল্পিত দিনের জন্য',
    text: 'Today may look nothing like the plan. That does not erase the effort you already made.',
    textBn: 'আজ পরিকল্পনার মতো নাও দেখাতে পারে। তাতে আপনার ইতিমধ্যে করা চেষ্টা মুছে যায় না।',
    tone: 'hopeful',
  },
  {
    id: 'survived',
    label: 'For hard moments',
    labelBn: 'কঠিন মুহূর্তের জন্য',
    text: 'You have survived every hard moment so far, including the ones that felt endless.',
    textBn: 'এখন পর্যন্ত প্রতিটি কঠিন মুহূর্ত আপনি পেরিয়ে এসেছেন, যেগুলো শেষহীন লেগেছিল সেগুলোও।',
    tone: 'hopeful',
  },
  {
    id: 'gentle-room',
    label: 'For making room',
    labelBn: 'জায়গা করে দেওয়ার জন্য',
    text: 'Make a little room around the feeling instead of arguing with it. Room is often enough.',
    textBn: 'অনুভূতির সঙ্গে তর্ক না করে তার চারপাশে একটু জায়গা করে দিন। জায়গাই প্রায়ই যথেষ্ট।',
    tone: 'gentle',
  },
  {
    id: 'practical-one-thing',
    label: 'For the next thing',
    labelBn: 'পরের কাজের জন্য',
    text: 'Pick the smallest useful thing, do only that, and let the rest wait its turn.',
    textBn: 'সবচেয়ে ছোট উপকারী কাজটা বাছুন, শুধু সেটাই করুন, বাকিটাকে তার পালার জন্য অপেক্ষা করতে দিন।',
    tone: 'practical',
  },
  {
    id: 'practical-options',
    label: 'For options',
    labelBn: 'বিকল্পের জন্য',
    text: 'You usually have more options than anxiety admits: pause, sip water, step out, message someone.',
    textBn: 'সাধারণত উদ্বেগ যতটা স্বীকার করে, আপনার বিকল্প তার চেয়ে বেশি: থামুন, পানি খান, বাইরে যান, কাউকে বার্তা পাঠান।',
    tone: 'practical',
  },
  {
    id: 'hope-open-ended',
    label: 'For open endings',
    labelBn: 'খোলা শেষের জন্য',
    text: 'This chapter is not finished yet. Leave the ending open a little longer.',
    textBn: 'এই অধ্যায় এখনো শেষ হয়নি। শেষটা আরেকটু খোলা রাখুন।',
    tone: 'hopeful',
  },
] as const;

export const MOTIVATIONAL_NOTES_BY_TONE: Record<
  MotivationTone,
  readonly MotivationalNote[]
> = {
  gentle: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'gentle'),
  practical: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'practical'),
  hopeful: MOTIVATIONAL_NOTES.filter((n) => n.tone === 'hopeful'),
};
