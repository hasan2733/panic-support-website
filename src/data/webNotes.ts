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
 * Sources last checked: 2026-12-08.
 */

export interface WebNote {
  id: string;
  /** Person the note is summarised from. */
  speaker: string;
  /** Short theme label shown on the card. */
  label: string;
  /** Our own short summary of the theme — not an exact quote. */
  summary: string;
  sourceName: string;
  sourceUrl: string;
}

/** Sheikh / Islamic notes — shown only inside Islamic reflections. */
export const SHEIKH_WEB_NOTES: WebNote[] = [
  {
    id: 'omar-suleiman-anxiety-future',
    speaker: 'Dr. Omar Suleiman',
    label: 'Anxiety about the future',
    summary:
      'Summary: instead of fixating on every way things could go wrong, prepare the few routes by which they could go right, and do not leave hopeless or helpless.',
    sourceName: 'Yaqeen Institute lecture',
    sourceUrl:
      'https://app.yaqeen.io/watch/lecture/how-to-handle-anxiety-about-the-future-after-covid-gaza-and-ai-lecture-by-dr-omar-suleiman',
  },
  {
    id: 'omar-suleiman-patience-wisdom',
    speaker: 'Dr. Omar Suleiman',
    label: 'Patience and wisdom',
    summary:
      'Summary: patience (sabr) is expansive — it can steady the heart, tongue, and actions, and widen your perspective while you are hurting.',
    sourceName: 'Yaqeen Institute lecture',
    sourceUrl:
      'https://yaqeeninstitute.org/watch/lecture/finding-solace-through-patience-and-wisdom-dr-omar-suleiman',
  },
  {
    id: 'mufti-menk-hardship',
    speaker: 'Mufti Ismail Menk',
    label: 'During hardship',
    summary:
      'Summary: fear and anxiety in hard times are part of being tested; the Qur’anic response taught here is patience, with glad tidings for the patient.',
    sourceName: 'Khutbah by Mufti Menk (transcript)',
    sourceUrl:
      'https://www.khutbahapp.com/khutbah/mufti-menk/khutbah-by-mufti-menk-404e',
  },
  {
    id: 'mufti-menk-remedy-anxiety',
    speaker: 'Mufti Ismail Menk',
    label: 'Remembrance and trust',
    summary:
      'Summary: remembering Allah and placing trust in Him are presented as a path toward contentment of the heart in days of anxiety and uncertainty.',
    sourceName: 'Khutbah by Mufti Menk (transcript)',
    sourceUrl:
      'https://www.khutbahapp.com/khutbah/mufti-menk/remedy-your-anxiety-mufti-menk',
  },
  {
    id: 'ibn-al-qayyim-patience',
    speaker: 'Ibn al-Qayyim',
    label: 'Points on patience',
    summary:
      'Summary of his points on patience in Zad al-Ma‘ad: turning to Allah with patience and acceptance in a calamity carries a reward greater than what was lost.',
    sourceName: 'Amaliah — 9 Points on Patience (Zad al-Ma‘ad 4/189–195)',
    sourceUrl: 'https://www.amaliah.com/post/47440/9-points-on-patience-ibn-al-qayyim',
  },
  {
    id: 'omar-suleiman-ask-ease',
    speaker: 'Dr. Omar Suleiman',
    label: 'Ask for ease',
    summary:
      'Summary: in hardship, ask Allah for ease and well-being (‘afiyah) while practising patience, rather than expecting only more hardship.',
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
    summary:
      'Summary: the problem is not slipping up; it is thinking that if you cannot do something perfectly, you should not do it at all.',
    sourceName: 'JamesClear.com',
    sourceUrl:
      'https://jamesclear.com/quotes/too-often-we-fall-into-an-all-or-nothing-cycle-with-our-habits',
  },
  {
    id: 'mel-robbins-stuck',
    speaker: 'Mel Robbins',
    label: 'Feeling stuck',
    summary:
      'Summary: feeling stuck is not a failure; it is a natural human experience, and small actions can create momentum.',
    sourceName: 'MelRobbins.com — Motivation',
    sourceUrl: 'https://www.melrobbins.com/topic/motivation/',
  },
  {
    id: 'james-clear-motivation-easy',
    speaker: 'James Clear',
    label: 'When motivation is low',
    summary:
      'Summary: motivation comes and goes, so make the step easy enough that you can do it even when you do not feel very motivated.',
    sourceName: 'JamesClear.com',
    sourceUrl:
      'https://jamesclear.com/quotes/motivation-comes-and-goes-if-you-want-to-do-something-consistently-then-dont-pick-a-level-of-difficulty-that-requires-great-motivation',
  },
  {
    id: 'mel-robbins-act-first',
    speaker: 'Mel Robbins',
    label: 'Act first',
    summary:
      'Summary: do not wait to feel motivated; act first, and motivation often follows the action.',
    sourceName: 'MelRobbins.com — Motivation Is Garbage',
    sourceUrl: 'https://www.melrobbins.com/episode/episode-3/',
  },
  {
    id: 'tony-robbins-focus',
    speaker: 'Tony Robbins',
    label: 'Choose your focus',
    summary:
      'Summary: where focus goes, energy flows — choosing one clear, meaningful next action can redirect your energy.',
    sourceName: 'TonyRobbins.com',
    sourceUrl: 'https://www.tonyrobbins.com/blog/where-focus-goes-energy-flows',
  },
  {
    id: 'james-clear-habits-goals',
    speaker: 'James Clear',
    label: 'Habits over goals',
    summary:
      'Summary: when there is a gap between your habits and your goals, your habits win — so build the small daily habit.',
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
