import { mean, round1 } from './aggregate';
import type { DailyCheckin, Lang } from './types';

// Pattern rules with thresholds: ≥14 logged days, ≥4/group, diff ≥1.0, max 3.
// Wording: "tends to go together" — never causal.
export interface PatternCard { id: string; en: string; bn: string; nA: number; nB: number }

const dayMs = (d: string) => Date.parse(`${d}T00:00:00`);

/** One row per calendar date (last wins) — duplicates never inflate n. */
export function dedupeByDate(checkins: DailyCheckin[]): DailyCheckin[] {
  const byDate = new Map<string, DailyCheckin>();
  [...checkins].sort((a, b) => a.date.localeCompare(b.date)).forEach((c) => byDate.set(c.date, c));
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function compare(
  days: DailyCheckin[], inA: (c: DailyCheckin) => boolean, inB: (c: DailyCheckin) => boolean,
  value: (c: DailyCheckin) => number | null, minGroup = 4, minDiff = 1.0,
) {
  // Thresholds count answered values on distinct dates, not rows.
  const a = days.filter((c) => inA(c) && value(c) != null);
  const b = days.filter((c) => inB(c) && value(c) != null);
  if (a.length < minGroup || b.length < minGroup) return null;
  const ma = mean(a.map(value)), mb = mean(b.map(value));
  if (ma == null || mb == null || Math.abs(ma - mb) < minDiff) return null;
  return { ma: round1(ma)!, mb: round1(mb)!, nA: a.length, nB: b.length };
}

export function patternCards(checkins: DailyCheckin[]): PatternCard[] {
  const sorted = dedupeByDate(checkins);
  if (sorted.length < 14) return [];
  const cards: (PatternCard & { strength: number })[] = [];
  // Sleep <6h vs ≥7h → NEXT-day anxiety
  // Only consecutive calendar days count as "next day".
  const pairs = sorted.slice(0, -1)
    .filter((c, i) => dayMs(sorted[i + 1].date) - dayMs(c.date) === 86400000)
    .map((c) => ({ sleep: c.sleepHours, nextAnx: sorted[sorted.indexOf(c) + 1].anxietyAvg }));
  const sleepCmp = compare(
    pairs.map((p) => ({ sleepHours: p.sleep, anxietyAvg: p.nextAnx }) as DailyCheckin),
    (c) => (c.sleepHours ?? 99) < 6, (c) => (c.sleepHours ?? 0) >= 7, (c) => c.anxietyAvg,
  );
  if (sleepCmp) cards.push({ id: 'sleep', strength: Math.abs(sleepCmp.ma - sleepCmp.mb), nA: sleepCmp.nA, nB: sleepCmp.nB,
    en: `After nights under 6h sleep, next-day anxiety averaged ${sleepCmp.ma} (${sleepCmp.nA} days); after 7h+ it averaged ${sleepCmp.mb} (${sleepCmp.nB} days). These tend to go together in your data.`,
    bn: `৬ ঘণ্টার কম ঘুমের পরের দিন উদ্বেগের গড় ছিল ${sleepCmp.ma} (${sleepCmp.nA} দিন); ৭ ঘণ্টা বা বেশি ঘুমের পরে গড় ${sleepCmp.mb} (${sleepCmp.nB} দিন)। আপনার তথ্যে এ দুটি একসঙ্গে যেতে দেখা যায় — এটি কারণের প্রমাণ নয়।` });
  const gamesH = (c: DailyCheckin) => (c.timeStructuring ? c.timeStructuring.allocations.games / 60 : null);
  const gamesCmp = compare(sorted, (c) => (gamesH(c) ?? 0) >= 3, (c) => gamesH(c) != null && gamesH(c)! < 1.5, (c) => c.anxietyAvg);
  if (gamesCmp) cards.push({ id: 'games', strength: Math.abs(gamesCmp.ma - gamesCmp.mb), nA: gamesCmp.nA, nB: gamesCmp.nB,
    en: `On days with 3h+ games/mental loops, anxiety averaged ${gamesCmp.ma} (${gamesCmp.nA} days) vs ${gamesCmp.mb} on low-loop days (${gamesCmp.nB} days). These tend to go together in your data.`,
    bn: `যেদিন মানসিক চক্র ৩ ঘণ্টা বা বেশি ছিল, উদ্বেগের গড় ${gamesCmp.ma} (${gamesCmp.nA} দিন); কম চক্রের দিনে ${gamesCmp.mb} (${gamesCmp.nB} দিন)। আপনার তথ্যে এ দুটি একসঙ্গে যেতে দেখা যায় — এটি কারণের প্রমাণ নয়।` });
  const intH = (c: DailyCheckin) => (c.timeStructuring ? c.timeStructuring.allocations.intimacy / 60 : null);
  const intCmp = compare(sorted, (c) => (intH(c) ?? 0) >= 1, (c) => intH(c) === 0, (c) => c.mood);
  if (intCmp) cards.push({ id: 'intimacy', strength: Math.abs(intCmp.ma - intCmp.mb), nA: intCmp.nA, nB: intCmp.nB,
    en: `Days with 1h+ genuine connection had mood averaging ${intCmp.ma} (${intCmp.nA} days) vs ${intCmp.mb} with none (${intCmp.nB} days). These tend to go together in your data.`,
    bn: `যেদিন ১ ঘণ্টা বা বেশি আন্তরিক সংযোগ ছিল, মেজাজের গড় ${intCmp.ma} (${intCmp.nA} দিন); একেবারে না থাকলে ${intCmp.mb} (${intCmp.nB} দিন)। আপনার তথ্যে এ দুটি একসঙ্গে যেতে দেখা যায় — এটি কারণের প্রমাণ নয়।` });
  const caff = compare(sorted, (c) => c.caffeine === 'twoPlus', (c) => c.caffeine === 'none',
    (c) => (c.panicCount > 0 ? 10 : 0), 5, 2.0);
  // Direction checked: only claim "more" when the data actually says so.
  if (caff) {
    const more = caff.ma > caff.mb;
    cards.push({ id: 'caffeine', strength: Math.abs(caff.ma - caff.mb) / 5, nA: caff.nA, nB: caff.nB,
      en: more
        ? `Panic happened on more of your 2+ caffeine days (${caff.nA} days logged) than no-caffeine days (${caff.nB} days). These tend to go together in your data — counts, not proof.`
        : `Panic happened on fewer of your 2+ caffeine days (${caff.nA} days logged) than no-caffeine days (${caff.nB} days). These tend to go together in your data — counts, not proof.`,
      bn: more
        ? `বেশি ক্যাফেইনের দিনে (${caff.nA} দিন) প্যানিক বেশি দেখা গেছে, ক্যাফেইন ছাড়া দিনের (${caff.nB} দিন) তুলনায়। আপনার তথ্যে এ দুটি একসঙ্গে যেতে দেখা যায় — এটি সংখ্যা মাত্র, প্রমাণ নয়।`
        : `বেশি ক্যাফেইনের দিনে (${caff.nA} দিন) প্যানিক কম দেখা গেছে, ক্যাফেইন ছাড়া দিনের (${caff.nB} দিন) তুলনায়। আপনার তথ্যে এ দুটি একসঙ্গে যেতে দেখা যায় — এটি সংখ্যা মাত্র, প্রমাণ নয়।` });
  }
  return cards.sort((a, b) => b.strength - a.strength).slice(0, 3).map(({ strength: _s, ...c }) => c);
}

export const cardText = (c: PatternCard, lang: Lang) => (lang === 'bn' ? c.bn : c.en);
