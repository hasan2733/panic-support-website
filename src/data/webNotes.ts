/**
 * Web-sourced notes for Faith Corner.
 *
 * Maintainable curated system: each entry is a SHORT SUMMARY (paraphrase,
 * never presented as an exact quote) of a theme from a reputable web
 * source, with the source name and a working link so anyone can check the
 * original. No random quote/hadith APIs are used, because their
 * attribution and authenticity cannot be verified.
 *
 * Rules for adding entries:
 * - Verify the source page actually supports the summary.
 * - Label summaries as summaries; never invent quotes or attribution.
 * - Do not copy long copyrighted text.
 * - Keep sheikh/Islamic notes and general motivational notes separate.
 * - Review links periodically (see issue #128).
 *
 * Sources last checked: 2026-12-14 (#128 review: all 12 links live and
 * supporting their summaries; three summaries tightened to what the
 * linked page itself says).
 */

/**
 * Date the curated source links/summaries were last reviewed (#128).
 * Shown to readers as-is; update only after an actual re-check.
 */
export const WEB_NOTES_SOURCES_CHECKED = '2026-12-14';

export interface WebNote {
  id: string;
  /** Person the note is summarised from. */
  speaker: string;
  /** Short theme label shown on the card. */
  label: string;
  labelBn?: string;
  /** Our own short summary of the theme — not an exact quote. */
  summary: string;
  summaryBn?: string;
  sourceName: string;
  sourceUrl: string;
}

/** Sheikh / Islamic notes — shown only inside Islamic reflections. */
export const SHEIKH_WEB_NOTES: WebNote[] = [
  {
    id: 'omar-suleiman-anxiety-future',
    speaker: 'Dr. Omar Suleiman',
    label: 'Anxiety about the future',
    labelBn: 'ভবিষ্যৎ নিয়ে উদ্বেগ',
    summary:
      'Summary: instead of fixating on every way things could go wrong, prepare the few routes by which they could go right, and do not leave hopeless or helpless.',
    summaryBn:
      'সংক্ষেপ: সবকিছু কীভাবে খারাপ হতে পারে তাতে আটকে না থেকে, কীভাবে ভালো হতে পারে তার কয়েকটি পথের প্রস্তুতি নিন, আর আশাহীন বা অসহায় হয়ে ছেড়ে দেবেন না।',
    sourceName: 'Yaqeen Institute lecture',
    sourceUrl:
      'https://app.yaqeen.io/watch/lecture/how-to-handle-anxiety-about-the-future-after-covid-gaza-and-ai-lecture-by-dr-omar-suleiman',
  },
  {
    id: 'omar-suleiman-patience-wisdom',
    speaker: 'Dr. Omar Suleiman',
    label: 'Patience and wisdom',
    labelBn: 'ধৈর্য ও প্রজ্ঞা',
    summary:
      'Summary: patience (sabr) is expansive — it can steady the heart, tongue, and actions, and widen your perspective while you are hurting.',
    summaryBn:
      'সংক্ষেপ: ধৈর্য (সবর) বিস্তৃত — এটি হৃদয়, জিহ্বা ও কাজকে স্থির করতে পারে, আর কষ্টের সময় দৃষ্টিভঙ্গি প্রশস্ত করতে পারে।',
    sourceName: 'Yaqeen Institute lecture',
    sourceUrl:
      'https://yaqeeninstitute.org/watch/lecture/finding-solace-through-patience-and-wisdom-dr-omar-suleiman',
  },
  {
    id: 'mufti-menk-hardship',
    speaker: 'Mufti Ismail Menk',
    label: 'During hardship',
    labelBn: 'কষ্টের সময়',
    summary:
      'Summary: fear and anxiety in hard times are part of being tested; the Qur’anic response taught here is patience, with glad tidings for the patient.',
    summaryBn:
      'সংক্ষেপ: কঠিন সময়ে ভয় ও উদ্বেগ পরীক্ষার অংশ; এখানে শেখানো কুরআনিক প্রতিক্রিয়া হলো ধৈর্য, ধৈর্যশীলদের জন্য সুসংবাদসহ।',
    sourceName: 'Khutbah by Mufti Menk (transcript)',
    sourceUrl:
      'https://www.khutbahapp.com/khutbah/mufti-menk/khutbah-by-mufti-menk-404e',
  },
  {
    id: 'mufti-menk-remedy-anxiety',
    speaker: 'Mufti Ismail Menk',
    label: 'Remembrance and trust',
    labelBn: 'স্মরণ ও আস্থা',
    summary:
      'Summary: remembering Allah and placing trust in Him are presented as a path toward contentment of the heart in days of anxiety and uncertainty.',
    summaryBn:
      'সংক্ষেপ: আল্লাহকে স্মরণ করা ও তাঁর ওপর আস্থা রাখাকে উদ্বেগ ও অনিশ্চয়তার দিনে হৃদয়ের প্রশান্তির পথ হিসেবে তুলে ধরা হয়েছে।',
    sourceName: 'Khutbah by Mufti Menk (transcript)',
    sourceUrl:
      'https://www.khutbahapp.com/khutbah/mufti-menk/remedy-your-anxiety-mufti-menk',
  },
  {
    id: 'ibn-al-qayyim-patience',
    speaker: 'Ibn al-Qayyim',
    label: 'Points on patience',
    labelBn: 'ধৈর্য নিয়ে কয়েকটি বিষয়',
    summary:
      'Summary of his points on patience in Zad al-Ma‘ad: turning to Allah with patience and acceptance in a calamity carries a reward greater than what was lost.',
    summaryBn:
      'যাদ আল-মা‘আদে তাঁর ধৈর্যের বিষয়গুলোর সংক্ষেপ: বিপদে ধৈর্য ও মেনে নিয়ে আল্লাহর দিকে ফেরা, যা হারিয়েছে তার চেয়ে বড় পুরস্কার বয়ে আনে।',
    sourceName: 'Amaliah — 9 Points on Patience (Zad al-Ma‘ad 4/189–195)',
    sourceUrl: 'https://www.amaliah.com/post/47440/9-points-on-patience-ibn-al-qayyim',
  },
  {
    id: 'omar-suleiman-ask-ease',
    speaker: 'Dr. Omar Suleiman',
    label: 'Ask for ease',
    labelBn: 'সহজতা চান',
    summary:
      'Summary: in hardship, ask Allah for ease and well-being (‘afiyah) while practising patience, rather than expecting only more hardship.',
    summaryBn:
      'সংক্ষেপ: কষ্টে, শুধু আরও কষ্ট আশা না করে, ধৈর্য চর্চার পাশাপাশি আল্লাহর কাছে সহজতা ও কল্যাণ (‘আফিয়াহ) চান।',
    sourceName: 'Yaqeen Institute — Prayers of the Pious',
    sourceUrl:
      'https://yaqeeninstitute.org/watch/series/prayers-of-the-pious/episode-20-dont-ask-allah-for-forgiveness-prayers-of-the-pious-ramadan-series',
  },
];

/** Motivational-speaker / general notes — non-religious, for anyone. */
export const MOTIVATIONAL_WEB_NOTES: WebNote[] = [
  {
    id: 'james-clear-all-or-nothing',
    speaker: 'James Clear',
    label: 'Slipping up',
    labelBn: 'হোঁচট খাওয়া',
    summary:
      'Summary: the problem is not slipping up; it is thinking that if you cannot do something perfectly, you should not do it at all.',
    summaryBn:
      'সংক্ষেপ: সমস্যা হোঁচট খাওয়া নয়; সমস্যা হলো ভাবা যে নিখুঁতভাবে করতে না পারলে একেবারেই করা উচিত নয়।',
    sourceName: 'JamesClear.com',
    sourceUrl:
      'https://jamesclear.com/quotes/too-often-we-fall-into-an-all-or-nothing-cycle-with-our-habits',
  },
  {
    id: 'mel-robbins-stuck',
    speaker: 'Mel Robbins',
    label: 'Feeling stuck',
    labelBn: 'আটকে থাকা অনুভব',
    summary:
      'Summary: feeling stuck is not a failure; it is a natural human experience.',
    summaryBn:
      'সংক্ষেপ: আটকে থাকা অনুভব ব্যর্থতা নয়; এটি স্বাভাবিক মানবিক অভিজ্ঞতা।',
    sourceName: 'MelRobbins.com — Motivation',
    sourceUrl: 'https://www.melrobbins.com/topic/motivation/',
  },
  {
    id: 'james-clear-motivation-easy',
    speaker: 'James Clear',
    label: 'When motivation is low',
    labelBn: 'প্রেরণা কম থাকলে',
    summary:
      'Summary: motivation comes and goes, so make the step easy enough that you can do it even when you do not feel very motivated.',
    summaryBn:
      'সংক্ষেপ: প্রেরণা আসে আর যায়, তাই ধাপটাকে এত সহজ করুন যাতে খুব প্রেরণা না থাকলেও তা করতে পারেন।',
    sourceName: 'JamesClear.com',
    sourceUrl:
      'https://jamesclear.com/quotes/motivation-comes-and-goes-if-you-want-to-do-something-consistently-then-dont-pick-a-level-of-difficulty-that-requires-great-motivation',
  },
  {
    id: 'mel-robbins-act-first',
    speaker: 'Mel Robbins',
    label: 'Act first',
    labelBn: 'আগে কাজ করুন',
    summary:
      'Summary: do not wait to feel motivated; act first, and motivation often follows the action.',
    summaryBn:
      'সংক্ষেপ: প্রেরণা অনুভবের জন্য অপেক্ষা করবেন না; আগে কাজ করুন, প্রেরণা প্রায়ই কাজের পেছনে আসে।',
    sourceName: 'MelRobbins.com — Motivation Is Garbage',
    sourceUrl: 'https://www.melrobbins.com/episode/episode-3/',
  },
  {
    id: 'tony-robbins-focus',
    speaker: 'Tony Robbins',
    label: 'Choose your focus',
    labelBn: 'মনোযোগ বাছুন',
    summary:
      'Summary: where focus goes, energy flows — focusing on a clear goal and on the positive directs your energy there.',
    summaryBn:
      'সংক্ষেপ: যেখানে মনোযোগ যায়, সেখানে শক্তি বয়ে যায় — স্পষ্ট লক্ষ্য ও ইতিবাচক দিকে মনোযোগ দিলে শক্তি সেদিকেই যায়।',
    sourceName: 'TonyRobbins.com',
    sourceUrl: 'https://www.tonyrobbins.com/blog/where-focus-goes-energy-flows',
  },
  {
    id: 'james-clear-habits-goals',
    speaker: 'James Clear',
    label: 'Habits over goals',
    labelBn: 'অভ্যাস বনাম লক্ষ্য',
    summary:
      'Summary: when there is a gap between your habits and your goals, your habits will always win.',
    summaryBn:
      'সংক্ষেপ: অভ্যাস ও লক্ষ্যের মধ্যে ফাঁক থাকলে, অভ্যাসই সবসময় জিতবে।',
    sourceName: 'JamesClear.com',
    sourceUrl:
      'https://jamesclear.com/quotes/whenever-there-is-a-gap-between-your-habits-and-your-goals-your-habits-will-always-win',
  },
];

/**
 * Pick `count` notes for the current hour slot (auto-updates time by time),
 * optionally shifted by `offset` so "Show other notes" rotates further.
 */
export function rotatedNotes(notes: WebNote[], count: number, offset = 0, now = Date.now()): WebNote[] {
  if (notes.length === 0) return [];
  const hourSlot = Math.floor(now / 3_600_000);
  const start = ((hourSlot + offset) % notes.length + notes.length) % notes.length;
  const picked: WebNote[] = [];
  for (let i = 0; i < Math.min(count, notes.length); i += 1) {
    picked.push(notes[(start + i) % notes.length]);
  }
  return picked;
}
