/**
 * Written narrative for the report: plain-language description sections
 * generated from the person's actual data — overview, patterns,
 * gaps/missed days, strengths/progress, and gentle next steps.
 * Rule-based only — no AI, no diagnosis, no labels, no single score,
 * no streaks or guilt wording, and nothing causal: patterns are
 * things that tend to go together in logged data.
 *
 * Every number cites its denominator. Episodes are unified across
 * check-in and tracker (dedupe by id/linkedCheckinDate) and episodes
 * classified "no"/"unsure" are never counted as panic. Chat appears
 * as counts only, with disclosure — message content is never used.
 */
import { mean, noteKeywords, topCounts, type AllReportData } from './allData';
import { round1, type ReportData } from './aggregate';
import { unifyEpisodes, type UnifiedEpisodes } from './episodes';
import { cardText, patternCards } from './insights';
import { TIME_MODES, type DailyCheckin, type Lang, type TimeMode } from './types';
import { dramaRoleLabel, formatReportDate, labelCounts, moodLabel, practiceKindLabel, sleepQualityLabel } from './labels';
import { symptomBn } from '../data/symptoms';

export interface SummaryInput {
  d: ReportData;
  extra: AllReportData;
  daysInPeriod: number;
  /** Period check-ins, for episode dedupe, follow-ups and pattern cards. */
  checkins?: DailyCheckin[];
}

export type NarrativeSection = 'overview' | 'patterns' | 'gaps' | 'strengths' | 'nextSteps';
export type Narrative = Record<NarrativeSection, string[]>;

const f = (x: number | null) => (x == null ? '–' : String(round1(x)));
const list = (pairs: [string, number][]) => pairs.map(([k, v]) => `${k} (${v})`).join(', ');

const MODE_LABEL: Record<Lang, Record<TimeMode, string>> = {
  en: { withdrawal: 'Withdrawal', rituals: 'Rituals', pastimes: 'Pastimes', activities: 'Activities', games: 'Games / mental loops', intimacy: 'Intimacy' },
  bn: { withdrawal: 'সরে থাকা', rituals: 'রীতি/অভ্যাস', pastimes: 'হালকা আড্ডা', activities: 'কাজ/লক্ষ্য', games: 'মানসিক চক্র', intimacy: 'আন্তরিক সংযোগ' },
};

interface EpisodeCounts { panic: number; panicDays: number; unsure: number; notPanic: number; merged: number }

function episodeCounts(input: SummaryInput): { counts: EpisodeCounts; unified: UnifiedEpisodes | null } {
  const { d, extra, checkins } = input;
  if (checkins) {
    const unified = unifyEpisodes(checkins, extra.trackerEpisodes);
    return {
      unified,
      counts: {
        panic: unified.panic.length, panicDays: unified.panicDays,
        unsure: unified.unsure.length, notPanic: unified.notPanic.length,
        merged: unified.duplicatesMerged,
      },
    };
  }
  // Without check-in detail, tracker entries linked to a check-in day
  // (or carrying the deterministic checkin_ id) are assumed to be the
  // same episode already counted in d.panicTotal — never double-count.
  const standalone = extra.trackerEpisodes.filter(
    (e) => !e.linkedCheckinDate && !/^checkin_\d{4}-\d{2}-\d{2}$/.test(e.id ?? ''),
  );
  const yes = standalone.filter((e) => e.classification === 'yes');
  return {
    unified: null,
    counts: {
      panic: d.panicTotal + yes.length,
      panicDays: d.panicDays,
      unsure: extra.trackerEpisodes.filter((e) => e.classification === 'unsure').length,
      notPanic: extra.trackerEpisodes.filter((e) => e.classification === 'no').length,
      merged: extra.trackerEpisodes.length - standalone.length,
    },
  };
}

export function buildNarrative(input: SummaryInput, lang: Lang): Narrative {
  const { d, extra, daysInPeriod, checkins } = input;
  const bn = lang === 'bn';
  const practice = extra.practice ?? [];
  const exposure = extra.exposure ?? [];
  const chatDays = extra.chatDays ?? [];
  const chatUser = chatDays.reduce((a, c) => a + c.user, 0);
  const chatAssistant = chatDays.reduce((a, c) => a + c.assistant, 0);
  const cbt = extra.notes.filter((n) => n.kind === 'cbt').length;
  const quick = extra.notes.filter((n) => n.kind === 'quick').length;
  const otherNotes = extra.notes.length - cbt - quick;
  const sleepLogMean = mean(extra.sleepLogs.map((s) => s.hours));
  const sleepMean = d.sleepMean ?? sleepLogMean;
  const sleepN = d.sleepDays || extra.sleepLogs.length;
  const qualityCounts = labelCounts(topCounts(extra.sleepLogs.map((s) => s.quality), 4), (k) => sleepQualityLabel(k, lang));
  const moodCounts = labelCounts(topCounts(extra.moodLogs.map((m) => m.mood), 3), (k) => moodLabel(k, lang));
  const { counts: ep, unified } = episodeCounts(input);
  const keywords = noteKeywords(extra.notes, 5);
  const feelings = topCounts(extra.notes.flatMap((n) => n.feelings ?? []), 4);
  const tags = topCounts(extra.notes.flatMap((n) => n.thoughtTags ?? []), 4);
  const behaviors = topCounts(extra.notes.flatMap((n) => n.behaviors ?? []), 4);
  const dramaExits = extra.drama.filter((x) => x.exited).length;
  const roleCounts = labelCounts(topCounts(extra.drama.map((x) => x.enteredAs), 3), (k) => dramaRoleLabel(k, lang));
  const practiceMinutes = practice.reduce((a, p) => a + (p.minutes ?? 0), 0);
  const practiceDays = new Set(practice.map((p) => p.date)).size;
  const practiceKinds = labelCounts(topCounts(practice.map((p) => p.kind), 3), (k) => practiceKindLabel(k, lang));
  const exposureAttempts = exposure.flatMap((s) => s.attempts);
  const fearChange = mean(exposureAttempts.map((a) => a.before - a.after));
  const followUps = (checkins ?? []).flatMap((c) =>
    Object.entries(c.followUps ?? {}).map(([mode, answer]) => ({ mode: mode as TimeMode, answer: answer ?? '' })));
  const overview: string[] = [];
  const patterns: string[] = [];
  const gaps: string[] = [];
  const strengths: string[] = [];
  const nextSteps: string[] = [];

  // ---------- Overview ----------
  overview.push(bn
    ? `এই সারসংক্ষেপ তৈরি হয়েছে ${daysInPeriod} দিনের মধ্যে ${d.daysLogged} দিনের চেক-ইন, ${cbt}টি CBT নোট, ${quick}টি ছোট নোট${otherNotes ? `, ${otherNotes}টি অন্যান্য নোট` : ''}, এপিসোড ট্র্যাকারের ${extra.trackerEpisodes.length}টি এন্ট্রি, ${extra.sleepLogs.length}টি ঘুমের লগ, ${extra.moodLogs.length}টি মেজাজের লগ, ${extra.drama.length}টি Drama Triangle অনুশীলন, ${practice.length}টি অনুশীলন সেশন, ${exposure.length}টি এক্সপোজার ধাপ এবং চ্যাটের শুধু সংখ্যা (${chatUser + chatAssistant}টি বার্তা, বিষয়বস্তু ব্যবহার করা হয়নি) থেকে। যা লগ করা হয়নি তা অনুমান করা হয়নি।`
    : `This summary is built from ${d.daysLogged} check-in days out of ${daysInPeriod}, ${cbt} CBT notes, ${quick} quick notes${otherNotes ? `, ${otherNotes} other notes` : ''}, ${extra.trackerEpisodes.length} episode-tracker entries, ${extra.sleepLogs.length} sleep logs, ${extra.moodLogs.length} mood logs, ${extra.drama.length} Drama Triangle practices, ${practice.length} practice sessions, ${exposure.length} exposure-ladder steps and chat message counts only (${chatUser + chatAssistant} messages; chat content is never used). Anything not logged was not guessed.`);

  const state: string[] = [];
  if (d.moodMean != null) state.push(bn ? `গড় মেজাজ ${f(d.moodMean)}/10 (${d.moodDays} দিনের উত্তর)` : `average mood ${f(d.moodMean)}/10 (from ${d.moodDays} answered days)`);
  if (d.anxietyMean != null) state.push(bn ? `গড় উদ্বেগ ${f(d.anxietyMean)}/10 (${d.anxietyDays} দিন)` : `average anxiety ${f(d.anxietyMean)}/10 (from ${d.anxietyDays} days)`);
  if (sleepMean != null) state.push(bn ? `গড় ঘুম ${f(sleepMean)} ঘণ্টা (${sleepN}টি রেকর্ড)` : `average sleep ${f(sleepMean)} hours (from ${sleepN} records)`);
  if (d.sleepQualityMean != null) state.push(bn ? `ঘুমের মান গড়ে ${f(d.sleepQualityMean)}/10` : `sleep quality averaged ${f(d.sleepQualityMean)}/10`);
  else if (qualityCounts.length) state.push(bn
    ? `ঘুমের মান সবচেয়ে বেশি লগ হয়েছে: ${list(qualityCounts)}`
    : `sleep quality was most often logged as: ${list(qualityCounts)}`);
  if (moodCounts.length) state.push(bn
    ? `মেজাজের লগে সবচেয়ে বেশি এসেছে ${moodCounts.map(([k, v]) => `${k} (${v} বার)`).join(', ')}`
    : `mood logs most often said ${moodCounts.map(([k, v]) => `${k} (${v}×)`).join(', ')}`);
  if (state.length) overview.push(bn ? `সার্বিক অবস্থা: ${state.join('; ')}।` : `Overall state: ${state.join('; ')}.`);

  if (d.bestDay && d.worstDay && d.bestDay.date !== d.worstDay.date) {
    overview.push(bn
      ? `সবচেয়ে ভালো দিন ছিল ${formatReportDate(d.bestDay.date, lang)} (মেজাজ ${d.bestDay.mood}/10), সবচেয়ে কঠিন দিন ${formatReportDate(d.worstDay.date, lang)} (মেজাজ ${d.worstDay.mood}/10)। একটা দিন দিয়ে নিজেকে বিচার করবেন না — ধারাটাই আসল।`
      : `Best day was ${formatReportDate(d.bestDay.date, lang)} (mood ${d.bestDay.mood}/10), hardest was ${formatReportDate(d.worstDay.date, lang)} (mood ${d.worstDay.mood}/10). One day does not define you — the trend matters more.`);
  }

  if (ep.panic > 0 || ep.unsure > 0 || ep.notPanic > 0) {
    const parts: string[] = [bn
      ? `এই সময়ে প্যানিক হিসেবে লগ হয়েছে ${ep.panic}টি এপিসোড${ep.panicDays ? ` (${ep.panicDays} দিনে)` : ''}`
      : `${ep.panic} episodes were logged as panic this period${ep.panicDays ? ` (across ${ep.panicDays} days)` : ''}`];
    if (ep.unsure) parts.push(bn ? `${ep.unsure}টি এপিসোড "নিশ্চিত নই" হিসেবে চিহ্নিত — সেগুলো প্যানিক হিসেবে গোনা হয়নি` : `${ep.unsure} marked "unsure" — not counted as panic`);
    if (ep.notPanic) parts.push(bn ? `${ep.notPanic}টি "প্যানিক নয়" হিসেবে চিহ্নিত — সেগুলোও গোনা হয়নি` : `${ep.notPanic} marked "not panic" — also not counted`);
    if (ep.merged) parts.push(bn ? `চেক-ইন ও ট্র্যাকারে একই এপিসোডের ${ep.merged}টি ডুপ্লিকেট রেকর্ড মিলিয়ে একবার গোনা হয়েছে` : `${ep.merged} duplicate record(s) of the same episode in check-in and tracker were counted once`);
    const symptoms = unified
      ? labelCounts(topCounts(unified.panic.flatMap((e) => e.symptoms), 4), (k) => (bn ? symptomBn(k) : k))
      : labelCounts(topCounts(extra.trackerEpisodes.filter((e) => e.classification === 'yes').flatMap((e) => e.symptoms), 4), (k) => (bn ? symptomBn(k) : k));
    if (symptoms.length) parts.push(bn ? `সাধারণ লক্ষণ: ${list(symptoms)}` : `common symptoms: ${list(symptoms)}`);
    if (d.topPlaces.length) parts.push(bn ? `জায়গা: ${list(d.topPlaces)}` : `places: ${list(d.topPlaces)}`);
    overview.push(parts.join('; ') + (bn ? '।' : '.'));
  } else {
    overview.push(bn
      ? 'এই সময়ে কোনো প্যানিক এপিসোড লগ হয়নি। লগ না হওয়া মানেই হয়নি এমন নয়, তবে লগ করা তথ্যে এপিসোড নেই।'
      : 'No panic episodes were logged this period. Not logging one does not prove none happened, but none appear in your data.');
  }

  if (d.beliefDrop != null && d.beliefPairs > 0) {
    // Sign matters: positive = belief fell after episodes, negative = it rose.
    if (d.beliefDrop > 0.5) overview.push(bn
      ? `${d.beliefPairs}টি এপিসোডে ভয়ের বিশ্বাস পরে গড়ে ${f(d.beliefDrop)} পয়েন্ট কমেছে — এপিসোড কেটে গেলে ভয়টা কম সত্যি মনে হয়েছে বলে লগ হয়েছে।`
      : `Across ${d.beliefPairs} episode(s), belief in the feared thought was on average ${f(d.beliefDrop)} points lower afterwards — as logged, the fear felt less true once the episode passed.`);
    else if (d.beliefDrop < -0.5) overview.push(bn
      ? `${d.beliefPairs}টি এপিসোডে ভয়ের বিশ্বাস পরে গড়ে ${f(-d.beliefDrop)} পয়েন্ট বেড়েছে — এপিসোডের পরেও ভয়টা শক্ত ছিল বলে লগ হয়েছে। এটি ব্যর্থতা নয়; কোন পরিস্থিতিতে এমন হয় তা লক্ষ করা যায়।`
      : `Across ${d.beliefPairs} episode(s), belief in the feared thought was on average ${f(-d.beliefDrop)} points higher afterwards — as logged, the fear stayed strong after the episode. That is not a failure; it is worth noticing in which situations this happens.`);
    else overview.push(bn
      ? `${d.beliefPairs}টি এপিসোডে ভয়ের বিশ্বাস আগে-পরে প্রায় একই ছিল।`
      : `Across ${d.beliefPairs} episode(s), belief in the feared thought was about the same before and after.`);
  }

  if (practice.length || exposure.length || extra.drama.length) {
    const parts: string[] = [];
    if (practice.length) parts.push(bn
      ? `অনুশীলন সেশন ${practice.length}টি (${practiceDays} দিনে${practiceMinutes ? `, মোট প্রায় ${practiceMinutes} মিনিট` : ''}; ধরন: ${list(practiceKinds)})`
      : `${practice.length} practice sessions across ${practiceDays} days${practiceMinutes ? `, about ${practiceMinutes} minutes in total` : ''} (kinds: ${list(practiceKinds)})`);
    if (exposure.length) parts.push(bn
      ? `এক্সপোজার সিঁড়িতে ${exposure.length}টি ধাপ, এই সময়ে ${exposureAttempts.length}বার চেষ্টা লগ হয়েছে`
      : `${exposure.length} exposure-ladder steps, with ${exposureAttempts.length} attempt(s) logged this period`);
    if (extra.drama.length) parts.push(bn
      ? `Drama Triangle অনুশীলন ${extra.drama.length} বার, তার মধ্যে ${dramaExits} বার প্রাপ্তবয়স্ক সাড়া দিয়ে বেরিয়ে এসেছেন; সবচেয়ে বেশি ঢুকেছেন ${roleCounts[0]?.[0] ?? '–'} ভূমিকায় (${roleCounts[0]?.[1] ?? 0} বার) — এটি লেবেল নয়, লক্ষ করার মতো একটি ধারা`
      : `Drama Triangle practice: ${extra.drama.length} sessions, exited with an Adult response ${dramaExits} times; most-entered role ${roleCounts[0]?.[0] ?? '–'} (${roleCounts[0]?.[1] ?? 0}×) — a pattern to notice, not a label`);
    overview.push(parts.join('; ') + (bn ? '।' : '.'));
  }

  // ---------- Patterns (descriptive, non-causal) ----------
  if (checkins) {
    for (const card of patternCards(checkins)) patterns.push(cardText(card, lang));
  }
  if (feelings.length || tags.length || behaviors.length || keywords.length) {
    const parts: string[] = [];
    if (feelings.length) parts.push(bn ? `নোটে বারবার এসেছে অনুভূতি: ${feelings.map(([k, v]) => `${k} (${v}টি নোটে)`).join(', ')}` : `Feelings named most in notes: ${feelings.map(([k, v]) => `${k} (${v} notes)`).join(', ')}`);
    if (tags.length) parts.push(bn ? `ভাবনার ট্যাগ: ${list(tags)}` : `thought tags: ${list(tags)}`);
    if (behaviors.length) parts.push(bn ? `আচরণ/যা করেছেন: ${list(behaviors)}` : `behaviours logged: ${list(behaviors)}`);
    if (keywords.length) parts.push(bn ? `বারবার আসা শব্দ: ${keywords.map(([k, v]) => `"${k}" (${v}টি নোটে)`).join(', ')} — এগুলো শুধু শব্দের হিসাব, কোনো ব্যাখ্যা নয়` : `repeated words: ${keywords.map(([k, v]) => `"${k}" (${v} notes)`).join(', ')} — simple word counts, not an interpretation`);
    if (parts.length) patterns.push(parts.join('; ') + (bn ? '।' : '.'));
  }
  if (followUps.length) {
    const byMode = TIME_MODES
      .map((mode) => ({ mode, answers: topCounts(followUps.filter((x) => x.mode === mode).map((x) => x.answer), 3) }))
      .filter((x) => x.answers.length);
    if (byMode.length) patterns.push(bn
      ? `ফলো-আপ উত্তরে: ${byMode.map((x) => `${MODE_LABEL.bn[x.mode]} — ${list(x.answers)}`).join('; ')}। এগুলো আপনার নিজের বেছে নেওয়া উত্তর, শুধু হিসাব।`
      : `Follow-up answers: ${byMode.map((x) => `${MODE_LABEL.en[x.mode]} — ${list(x.answers)}`).join('; ')}. These are your own chosen answers, shown as counts.`);
  }
  if (d.timeDays > 0) {
    const ranked = TIME_MODES
      .map((m) => ({ m, pct: d.timePct[m] }))
      .filter((x): x is { m: TimeMode; pct: number } => x.pct != null)
      .sort((a, b) => b.pct - a.pct);
    if (ranked.length) patterns.push(bn
      ? `${d.timeDays} দিনের সময়-বিন্যাসে জেগে থাকা সময়ের সবচেয়ে বড় অংশ গেছে ${MODE_LABEL.bn[ranked[0].m]}-এ (গড়ে ${f(ranked[0].pct)}%), তারপর ${ranked[1] ? `${MODE_LABEL.bn[ranked[1].m]} (${f(ranked[1].pct)}%)` : '–'}। কোনো আদর্শ ভাগ নেই — এটি শুধু আপনার লগ করা দিনগুলোর ছবি।`
      : `Across ${d.timeDays} days with a time split, the largest share of waking time went to ${MODE_LABEL.en[ranked[0].m]} (average ${f(ranked[0].pct)}%)${ranked[1] ? `, then ${MODE_LABEL.en[ranked[1].m]} (${f(ranked[1].pct)}%)` : ''}. There is no ideal split — this is just the picture from your logged days.`);
  }
  if (d.topHelped.length || d.avoidanceDays > 0 || (d.approachDays ?? 0) > 0) {
    const parts: string[] = [];
    if (d.topHelped.length) parts.push(bn ? `যা সাহায্য করেছে বলে লগ হয়েছে: ${list(d.topHelped)}` : `Logged as helpful: ${list(d.topHelped)}`);
    if (d.avoidanceDays > 0) parts.push(bn ? `এড়িয়ে চলা লগ হয়েছে ${d.avoidanceDays} দিনে — এড়ানো তখন শান্ত করে, কিন্তু পরে ভয়কে শক্ত রাখতে পারে` : `avoidance was logged on ${d.avoidanceDays} days — it calms in the moment but can keep fear strong later`);
    if ((d.approachDays ?? 0) > 0) parts.push(bn ? `এগিয়ে যাওয়া (approach) লগ হয়েছে ${d.approachDays} দিনে` : `approach was logged on ${d.approachDays} days`);
    patterns.push(parts.join('; ') + (bn ? '।' : '.'));
  }
  if (exposureAttempts.length && fearChange != null) {
    if (fearChange > 0.5) patterns.push(bn
      ? `এক্সপোজার চেষ্টায় ভয় গড়ে ${f(fearChange)} পয়েন্ট কমেছে চেষ্টার আগে থেকে পরে (${exposureAttempts.length}টি চেষ্টা) — আপনার লগ অনুযায়ী ধাপগুলো শেষ করা গেছে এবং ভয় কমেছে।`
      : `In exposure attempts, fear was on average ${f(fearChange)} points lower after than before (${exposureAttempts.length} attempt(s)) — as logged, the steps were completed and fear eased.`);
    else if (fearChange < -0.5) patterns.push(bn
      ? `এক্সপোজার চেষ্টায় ভয় গড়ে ${f(-fearChange)} পয়েন্ট বেড়েছে আগে থেকে পরে (${exposureAttempts.length}টি চেষ্টা) — হয়তো ধাপগুলো এখনো কঠিন; ছোট ধাপে ভাগ করা যেতে পারে।`
      : `In exposure attempts, fear was on average ${f(-fearChange)} points higher after than before (${exposureAttempts.length} attempt(s)) — the steps may still be hard; smaller steps could help.`);
  }
  if (!patterns.length) patterns.push(bn
    ? 'এখনো স্পষ্ট প্যাটার্ন বলার মতো যথেষ্ট তথ্য নেই। আরও কিছু দিন লগ হলে এখানে ধারা দেখা যাবে — ততদিন বর্ণনামূলক অংশগুলোই কাজে লাগবে।'
    : 'There is not enough logged data yet to describe clear patterns. With more days logged, patterns will appear here — until then the descriptive sections still count.');

  // ---------- Gaps / missed days (pointers, not faults) ----------
  if (d.missedDays > 0) gaps.push(bn
    ? `${daysInPeriod} দিনের মধ্যে ${d.missedDays} দিনে চেক-ইন নেই${d.longestGapDays > 1 ? `, সবচেয়ে লম্বা বিরতি ${d.longestGapDays} দিন` : ''}। বাদ যাওয়া দিন ব্যর্থতা নয় — তবে সেই দিনগুলোর ধারা এই প্রতিবেদনে দেখা যাবে না, তাই গড়গুলো শুধু লগ করা দিনের।`
    : `${d.missedDays} of ${daysInPeriod} days have no check-in${d.longestGapDays > 1 ? `, with a longest gap of ${d.longestGapDays} days` : ''}. Missed days are not a failure — but those days cannot appear in this report, so the numbers cover logged days only.`);
  const emptySources: string[] = [];
  if (!extra.notes.length) emptySources.push(bn ? 'কোনো নোট' : 'no notes');
  if (!practice.length) emptySources.push(bn ? 'কোনো অনুশীলন সেশন' : 'no practice sessions');
  if (!exposure.length) emptySources.push(bn ? 'কোনো এক্সপোজার ধাপ' : 'no exposure steps');
  if (!extra.sleepLogs.length && d.sleepDays === 0) emptySources.push(bn ? 'ঘুমের রেকর্ড নেই' : 'no sleep records');
  if (!extra.drama.length) emptySources.push(bn ? 'Drama Triangle অনুশীলন নেই' : 'no Drama Triangle practice');
  if (emptySources.length) gaps.push(bn
    ? `এই সময়ে যা একেবারেই লগ হয়নি: ${emptySources.join(', ')}। এগুলো থাকলে ছবিটা আরও পূর্ণ হতো — বাধ্যতামূলক নয়।`
    : `Not logged at all this period: ${emptySources.join(', ')}. These would make the picture fuller — they are not obligations.`);
  const lack: string[] = [];
  if (sleepMean != null && sleepMean < 6.5) lack.push(bn ? `ঘুম গড়ে কম (${f(sleepMean)} ঘণ্টা)` : `sleep is short on average (${f(sleepMean)}h)`);
  const intimacy = d.timePct.intimacy;
  if (intimacy != null && intimacy < 3) lack.push(bn ? 'আন্তরিক সংযোগের সময় খুব কম' : 'genuine-connection time is very low');
  const games = d.timePct.games;
  if (games != null && games > 20) lack.push(bn ? `মানসিক চক্রে জেগে থাকা সময়ের ${f(games)}% গেছে` : `mental loops took ${f(games)}% of waking time`);
  if (lack.length) gaps.push(bn
    ? `যা কম বলে মনে হচ্ছে: ${lack.join('; ')}। এগুলো দোষ নয়, পরের সময়ের জন্য ইঙ্গিত — প্রশ্ন হিসেবে ভাবুন: কোনটা সবচেয়ে বেশি টানছে?`
    : `What looks low: ${lack.join('; ')}. These are pointers for next period, not faults — as a question: which one pulls at you most?`);
  if (!gaps.length) gaps.push(bn
    ? 'এই সময়ে বড় কোনো ফাঁক চোখে পড়েনি — লগ করা তথ্য বেশ পূর্ণ।'
    : 'No large gaps stand out this period — the logged data is fairly complete.');

  // ---------- Strengths / progress (only what data supports) ----------
  if (d.daysLogged > 0) strengths.push(bn
    ? `${d.daysLogged} দিন চেক-ইন করেছেন — নিজের দিন লক্ষ করা নিজেই একটি দক্ষতা, আর এই তথ্যই প্যাটার্ন দেখতে সাহায্য করে।`
    : `You checked in on ${d.daysLogged} day(s) — noticing your own days is itself a skill, and it is what makes patterns visible.`);
  if (extra.notes.length) strengths.push(bn
    ? `${extra.notes.length}টি নোট লিখেছেন (CBT ${cbt}, ${bn ? 'ছোট নোট' : 'quick'} ${quick}${otherNotes ? `, অন্যান্য ${otherNotes}` : ''}) — ভাবনা লিখে ফেলা সেটাকে দেখার মতো করে তোলে।`
    : `You wrote ${extra.notes.length} note(s) (CBT ${cbt}, ${bn ? 'ছোট নোট' : 'quick'} ${quick}${otherNotes ? `, other ${otherNotes}` : ''}) — writing a thought down makes it something you can look at.`);
  if (practice.length) strengths.push(bn
    ? `${practiceDays} দিনে ${practice.length}টি অনুশীলন সেশন করেছেন${practiceMinutes ? ` (প্রায় ${practiceMinutes} মিনিট)` : ''}।`
    : `You practised ${practice.length} time(s) across ${practiceDays} day(s)${practiceMinutes ? ` (about ${practiceMinutes} minutes)` : ''}.`);
  if (exposureAttempts.length) strengths.push(bn
    ? `ভয়ের দিকে ${exposureAttempts.length}বার ছোট ধাপে এগিয়েছেন (এক্সপোজার চেষ্টা) — এগিয়ে যাওয়াই এই কাজের মূল অংশ।`
    : `You took ${exposureAttempts.length} small step(s) toward feared situations (exposure attempts) — approaching is the core of this work.`);
  if (dramaExits > 0) strengths.push(bn
    ? `Drama Triangle অনুশীলনে ${dramaExits} বার প্রাপ্তবয়স্ক সাড়া দিয়ে বেরিয়ে এসেছেন।`
    : `In Drama Triangle practice you exited with an Adult response ${dramaExits} time(s).`);
  if (d.beliefDrop != null && d.beliefDrop > 0.5) strengths.push(bn
    ? 'এপিসোডের পর ভয়ের বিশ্বাস কমেছে বলে লগ হয়েছে — নিরাপত্তা শেখার একটি চিহ্ন হতে পারে।'
    : 'Belief in the feared thought eased after episodes, as logged — that can be a sign of learning safety.');
  if (d.halves) {
    const h = d.halves;
    const moves: string[] = [];
    if (h.moodFirst != null && h.moodSecond != null && h.moodSecond - h.moodFirst >= 0.5)
      moves.push(bn ? `মেজাজের গড় প্রথমার্ধে ${f(h.moodFirst)} থেকে দ্বিতীয়ার্ধে ${f(h.moodSecond)}` : `average mood moved from ${f(h.moodFirst)} in the first half to ${f(h.moodSecond)} in the second`);
    if (h.anxietyFirst != null && h.anxietySecond != null && h.anxietyFirst - h.anxietySecond >= 0.5)
      moves.push(bn ? `উদ্বেগের গড় ${f(h.anxietyFirst)} থেকে ${f(h.anxietySecond)}` : `average anxiety moved from ${f(h.anxietyFirst)} to ${f(h.anxietySecond)}`);
    if (h.sleepFirst != null && h.sleepSecond != null && h.sleepSecond - h.sleepFirst >= 0.5)
      moves.push(bn ? `ঘুমের গড় ${f(h.sleepFirst)} থেকে ${f(h.sleepSecond)} ঘণ্টা` : `average sleep moved from ${f(h.sleepFirst)} to ${f(h.sleepSecond)} hours`);
    if (moves.length) strengths.push(bn
      ? `সময়ের দুই অর্ধেক তুলনা করলে (প্রথমার্ধে ${h.nFirst} দিন, দ্বিতীয়ার্ধে ${h.nSecond} দিনের উত্তর): ${moves.join('; ')}। এটি শুধু লগ করা দিনের তুলনা, কারণের প্রমাণ নয়।`
      : `Comparing the two halves of the period (${h.nFirst} answered days, then ${h.nSecond}): ${moves.join('; ')}. This compares logged days only — it does not prove a cause.`);
  }
  if (!strengths.length) strengths.push(bn
    ? 'এই সময়ের তথ্য থেকে শক্তির দিক আলাদা করে বলার মতো যথেষ্ট লগ নেই — একটি ছোট লগ দিয়েই শুরু করা যায়।'
    : 'There is not enough logged data this period to name strengths separately — one small log is a fine start.');

  // ---------- Gentle next steps (chosen from this period's data) ----------
  const steps: { focus: string; obstacle: string; plan: string }[] = [];
  if (sleepMean != null && sleepMean < 6.5) steps.push(bn
    ? { focus: 'ঘুম একটু বাড়ানো', obstacle: `গড় ঘুম ${f(sleepMean)} ঘণ্টা`, plan: 'যদি রাত ১১টা বাজে, তবে ফোন দূরে রেখে আলো কমিয়ে দেব' }
    : { focus: 'a little more sleep', obstacle: `average sleep was ${f(sleepMean)} hours`, plan: 'If it is 11pm, then the phone goes away and lights dim' });
  if (d.missedDays >= Math.ceil(daysInPeriod / 2)) steps.push(bn
    ? { focus: 'নিয়মিত ছোট চেক-ইন', obstacle: `${d.missedDays} দিন বাদ গেছে`, plan: 'যদি সকালের চা/নাস্তা শেষ হয়, তবে ২ মিনিটের চেক-ইন করব' }
    : { focus: 'small regular check-ins', obstacle: `${d.missedDays} days were missed`, plan: 'If breakfast is done, then I do a 2-minute check-in' });
  const nextStep = exposure.find((s) => s.attempts.length === 0) ?? exposure[0];
  if (exposure.length && nextStep) steps.push(bn
    ? { focus: `এক্সপোজার ধাপ "${nextStep.title}"`, obstacle: `প্রত্যাশিত ভয় ${nextStep.fear}/10`, plan: `যদি সপ্তাহে একটি শান্ত সময় পাই, তবে "${nextStep.title}" ধাপটি একবার চেষ্টা করে আগে-পরের ভয় লগ করব` }
    : { focus: `the exposure step "${nextStep.title}"`, obstacle: `expected fear ${nextStep.fear}/10`, plan: `If I find one calm slot this week, then I try "${nextStep.title}" once and log fear before and after` });
  else if (!exposure.length && ep.panic > 0) steps.push(bn
    ? { focus: 'একটি ছোট এগিয়ে-যাওয়ার ধাপ', obstacle: 'এড়িয়ে চলা ভয়কে শক্ত রাখতে পারে', plan: 'যদি ভয়ের জায়গার কাছাকাছি যাই, তবে সবচেয়ে ছোট ধাপটা বেছে নিয়ে একবার চেষ্টা করব' }
    : { focus: 'one small approach step', obstacle: 'avoidance can keep fear strong', plan: 'If I am near a feared place, then I pick the smallest step and try it once' });
  if (!practice.length) steps.push(bn
    ? { focus: 'একটি শান্ত করার অনুশীলন', obstacle: 'এই সময়ে কোনো অনুশীলন সেশন লগ হয়নি', plan: 'যদি টেনশন বাড়ে, তবে একটি ছোট breathing অনুশীলন করে সেশনটি লগ করব' }
    : { focus: 'one calming practice', obstacle: 'no practice sessions were logged this period', plan: 'If tension rises, then I do one short breathing practice and log the session' });
  if (games != null && games > 20) steps.push(bn
    ? { focus: 'মানসিক চক্রে বিরতি', obstacle: `জেগে থাকা সময়ের ${f(games)}% চক্রে গেছে`, plan: 'যদি একই ভাবনা ঘুরতে থাকে, তবে উঠে পানি খেয়ে ৫ মিনিট হাঁটব' }
    : { focus: 'pauses in mental loops', obstacle: `loops took ${f(games)}% of waking time`, plan: 'If the same thought keeps circling, then I get up, drink water and walk for 5 minutes' });
  if (intimacy != null && intimacy < 3) steps.push(bn
    ? { focus: 'একটু আন্তরিক সংযোগ', obstacle: 'সংযোগের সময় খুব কম লগ হয়েছে', plan: 'যদি সুযোগ পাই, তবে একজন বিশ্বস্ত মানুষের সঙ্গে খোলামেলা কথা বলব' }
    : { focus: 'a little genuine connection', obstacle: 'connection time was logged as very low', plan: 'If a chance comes, then I talk openly with one trusted person' });
  if (!steps.length) steps.push(bn
    ? { focus: 'যা কাজ করছে তা ধরে রাখা', obstacle: 'ব্যস্ত দিনে অভ্যাস ছুটে যেতে পারে', plan: 'যদি দিন ব্যস্ত হয়, তবে সবচেয়ে ছোট সংস্করণটা করব (২ মিনিটের চেক-ইন)' }
    : { focus: 'keeping what is working', obstacle: 'busy days can break routines', plan: 'If the day is busy, then I do the smallest version (a 2-minute check-in)' });

  const chosen = steps.slice(0, 3);
  nextSteps.push(bn
    ? `পরের সময়ের জন্য সর্বোচ্চ ৩টি ছোট পদক্ষেপ সাজানো হয়েছে এই সময়ের তথ্য থেকে: ${chosen.map((s, i) => `${i + 1}. ${s.focus} — বাধা: ${s.obstacle}; পরিকল্পনা: ${s.plan}`).join('। ')}। এগুলো পরামর্শ মাত্র; যেটা মানানসই মনে হয় সেটাই বেছে নিন, বাকিগুলো বাদ দিন।`
    : `Up to three small steps for next period, chosen from this period's data: ${chosen.map((s, i) => `${i + 1}. ${s.focus} — obstacle: ${s.obstacle}; plan: ${s.plan}`).join('. ')}. These are suggestions only; keep what fits and drop the rest.`);
  const first = chosen[0];
  nextSteps.push(bn
    ? `WOOP আকারে প্রথমটি: ইচ্ছা (Wish) — ${first.focus}। ফল (Outcome) — নিজের ভাষায় লিখুন কেমন লাগলে ভালো লাগবে: ______। বাধা (Obstacle) — ${first.obstacle}। পরিকল্পনা (Plan) — ${first.plan}। পরের প্রতিবেদনে মিলিয়ে দেখুন কী হলো; না হলেও সেটি তথ্য, ব্যর্থতা নয়।`
    : `The first one as a WOOP plan: Wish — ${first.focus}. Outcome — write in your own words how it would feel: ______. Obstacle — ${first.obstacle}. Plan — ${first.plan}. Compare in the next report; if it did not happen, that is information, not failure.`);

  return { overview, patterns, gaps, strengths, nextSteps };
}

/** Flat paragraph list (overview → patterns → gaps → strengths → next steps). */
export function buildSummary(input: SummaryInput, lang: Lang): string[] {
  const n = buildNarrative(input, lang);
  return [...n.overview, ...n.patterns, ...n.gaps, ...n.strengths, ...n.nextSteps];
}
