/**
 * All-data report adapter: merges every existing user data source into
 * the report, not only daily check-ins — CBT thought records (with
 * feelings, thought tags and behaviours), quick check-in notes,
 * faith/gratitude notes, reflections, episode tracker, sleep log
 * (hours + quality), mood log, Drama Triangle practice, practice
 * sessions, exposure-ladder steps/attempts, and chat message COUNTS
 * only (chat content is never read into the report).
 * Pure functions; period filtering and honest denominators live here.
 * Keyword counts are simple word counts with honest wording — no AI,
 * no diagnosis.
 */
import type {
  ChatMessage,
  Episode,
  ExposureStep,
  FaithNote,
  MoodLog,
  PracticeSession,
  Reflection,
  SleepLog,
  ThoughtRecord,
} from '../types';
import type { ReflectionEntry } from '../lib/dramaTriangle';
import type { Lang } from './types';

export type NoteKind = 'cbt' | 'quick' | 'faith' | 'reflection' | 'checkin';
export interface ReportNote {
  date: string; // YYYY-MM-DD local
  kind: NoteKind;
  /** Original sub-kind, e.g. faith 'gratitude'|'note', reflection 'weekly'|'general'. */
  subkind?: string;
  title?: string;
  text: string;
  feelings?: string[];
  thoughtTags?: string[];
  behaviors?: string[];
  intensity?: number | null;
}
export interface ReportTrackerEpisode {
  /** Firestore doc id when the caller provides it (WithId). */
  id?: string;
  date: string;
  /** Check-in day this episode belongs to, when the data layer links it. */
  linkedCheckinDate?: string;
  source?: string;
  intensity: number;
  symptoms: string[];
  context: string;
  afterwards: string;
  classification: string;
  minutesToNormal: number | null;
  /** Local hour logged (0-23); null when not recorded / check-in-derived. */
  hour?: number | null;
}
export interface ReportPractice {
  date: string;
  techniqueId: string;
  kind: PracticeSession['kind'];
  minutes: number | null;
}
export interface ReportExposureAttempt {
  date: string;
  before: number;
  after: number;
}
export interface ReportExposureStep {
  title: string;
  fear: number; // expected fear 0..10
  order: number;
  createdDate: string;
  /** Attempts inside the selected period (after filterAllData). */
  attempts: ReportExposureAttempt[];
  /** Attempts across all time, so period filtering stays honest. */
  attemptsTotal: number;
}
/** Chat is count-only by design: dates and message counts, never content. */
export interface ReportChatDay {
  date: string;
  user: number;
  assistant: number;
}

/** One learning-library progress entry (doc read / MCQ round). */
export interface ReportLearning {
  date: string;
  /** Doc/module id or title, as stored; never user free-text. */
  refId: string;
  sectionsRead: number | null;
  mcqRounds: number | null;
  bestScore: number | null;
  bestTotal: number | null;
}
/** One calm-game round. Games have no own store; rounds arrive via
 *  practiceSessions (kind/techniqueId) or a future games log. */
export interface ReportGame {
  date: string;
  gameId: string;
  minutes: number | null;
}
/**
 * Support network is COUNT-ONLY in the report, like chat: how many
 * trusted/emergency contacts exist and how often the user reached
 * out — names, phone numbers and emails never enter the report.
 */
export interface ReportSupportNetwork {
  trustedContacts: number;
  emergencyContacts: number;
  /** Reach-out dates inside the period (after filterAllData). */
  reachOutDates: string[];
  reachOutTotal: number;
}

export interface AllReportData {
  notes: ReportNote[];
  trackerEpisodes: ReportTrackerEpisode[];
  sleepLogs: { date: string; hours: number; quality: string }[];
  moodLogs: { date: string; mood: string }[];
  drama: ReflectionEntry[];
  practice: ReportPractice[];
  exposure: ReportExposureStep[];
  chatDays: ReportChatDay[];
  /** Optional so existing literal constructors keep compiling. */
  learning?: ReportLearning[];
  games?: ReportGame[];
  supportNetwork?: ReportSupportNetwork;
}

export const emptyAllData = (): AllReportData => ({
  notes: [],
  trackerEpisodes: [],
  sleepLogs: [],
  moodLogs: [],
  drama: [],
  practice: [],
  exposure: [],
  chatDays: [],
  learning: [],
  games: [],
  supportNetwork: {
    trustedContacts: 0,
    emergencyContacts: 0,
    reachOutDates: [],
    reachOutTotal: 0,
  },
});

/* Corrupt-row guards: stored/imported rows with wrong types degrade
 * to missing/skipped, never crash the report. */
const asArray = <T>(v: T[] | undefined | null): T[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
const asStr = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const asNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (v: unknown): string =>
  typeof v === 'string' && DATE_RE.test(v) ? v : '';

export const dateKeyOf = (ms: number): string => {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const joinParts = (parts: [string, string | undefined][]): string =>
  parts
    .filter(([, v]) => typeof v === 'string' && v.trim())
    .map(([k, v]) => `${k}: ${(v as string).trim()}`)
    .join(' · ');

const THOUGHT_LABELS = {
  en: {
    situation: 'Situation',
    thought: 'Thought',
    next: 'Next',
    automaticThought: 'Automatic thought',
    evidenceFor: 'Evidence for',
    evidenceAgainst: 'Evidence against',
    alternative: 'Alternative',
    balancedResponse: 'Balanced response',
    nextAction: 'Next action',
  },
  bn: {
    situation: 'পরিস্থিতি',
    thought: 'ভাবনা',
    next: 'পরের ধাপ',
    automaticThought: 'স্বয়ংক্রিয় ভাবনা',
    evidenceFor: 'পক্ষে প্রমাণ',
    evidenceAgainst: 'বিপক্ষে প্রমাণ',
    alternative: 'বিকল্প ভাবনা',
    balancedResponse: 'ভারসাম্যপূর্ণ সাড়া',
    nextAction: 'পরবর্তী পদক্ষেপ',
  },
} as const;

/**
 * Translate the field labels of a thought-record note built in English
 * (callers that build report data without a language). Only labels at
 * the start of the text or after the ' · ' joiner are touched; the
 * user's own words are never altered.
 */
export function localizeThoughtNoteText(text: string, lang: Lang): string {
  if (lang !== 'bn') return text;
  const pairs: [string, string][] = [
    ['Automatic thought', THOUGHT_LABELS.bn.automaticThought],
    ['Evidence against', THOUGHT_LABELS.bn.evidenceAgainst],
    ['Evidence for', THOUGHT_LABELS.bn.evidenceFor],
    ['Balanced response', THOUGHT_LABELS.bn.balancedResponse],
    ['Next action', THOUGHT_LABELS.bn.nextAction],
    ['Situation', THOUGHT_LABELS.bn.situation],
    ['Alternative', THOUGHT_LABELS.bn.alternative],
    ['Thought', THOUGHT_LABELS.bn.thought],
    ['Next', THOUGHT_LABELS.bn.next],
  ];
  let out = text;
  for (const [en, bn] of pairs) {
    out = out
      .replace(new RegExp(`^${en}: `), `${bn}: `)
      .replace(new RegExp(` · ${en}: `, 'g'), ` · ${bn}: `);
  }
  return out;
}

export function thoughtRecordToNote(
  r: ThoughtRecord,
  lang: Lang = 'en',
): ReportNote {
  const L = THOUGHT_LABELS[lang];
  const kind: NoteKind = r.entryMode === 'quick' ? 'quick' : 'cbt';
  const text =
    kind === 'quick'
      ? joinParts([
          [L.situation, r.situation],
          [L.thought, r.automaticThought],
          [L.next, r.nextAction],
        ])
      : joinParts([
          [L.situation, r.situation],
          [L.automaticThought, r.automaticThought],
          [L.evidenceFor, r.evidenceFor],
          [L.evidenceAgainst, r.evidenceAgainst],
          [L.alternative, r.alternativeThought],
          [L.balancedResponse, r.balancedResponse],
          [L.nextAction, r.nextAction],
        ]);
  return {
    date: dateKeyOf(r.createdAt),
    kind,
    text,
    feelings: asStrArr(r.feelings).length ? asStrArr(r.feelings) : undefined,
    thoughtTags: asStrArr(r.thoughtTags).length
      ? asStrArr(r.thoughtTags)
      : undefined,
    behaviors: asStrArr(r.behaviors).length ? asStrArr(r.behaviors) : undefined,
    intensity: asNum(r.intensity),
  };
}

/** Episode fields the canonical-data migration may add; read defensively. */
type EpisodeLike = Episode & {
  id?: string;
  linkedCheckinDate?: string;
  source?: string;
  localDate?: string;
};

export interface BuildAllDataInput {
  thoughtRecords?: ThoughtRecord[];
  episodes?: EpisodeLike[];
  sleepLogs?: SleepLog[];
  moodLogs?: MoodLog[];
  faithNotes?: FaithNote[];
  reflections?: Reflection[];
  drama?: ReflectionEntry[];
  practiceSessions?: (PracticeSession & { id?: string })[];
  exposureSteps?: (ExposureStep & { id?: string })[];
  /** Only role + timestamp are read; message content never enters the report. */
  chatMessages?: Pick<ChatMessage, 'role' | 'createdAt'>[];
  /**
   * Learning progress: either the lib/learningProgress state object
   * ({docs: {docId: {readSectionIds, updatedAt, mcq}}}) or a flat
   * entry list. Only ids/counts/scores are read.
   */
  learningProgress?:
    | { docs?: Record<string, unknown> }
    | {
        refId?: string;
        docId?: string;
        date?: string;
        createdAt?: number;
        updatedAt?: number;
        sectionsRead?: number;
        readSectionIds?: string[];
        mcqRounds?: number;
        bestScore?: number;
        bestTotal?: number;
      }[]
    | null;
  /**
   * Guest calm-game rounds logged separately from practice. Signed-in
   * rounds are derived from practiceSessions kind 'game' instead.
   */
  calmGames?: {
    gameId?: string;
    techniqueId?: string;
    date?: string;
    createdAt?: number;
    practicedOn?: string;
    minutes?: number;
  }[];
  /**
   * Support network, count-only: pass the contact lists (only their
   * lengths are read — names/numbers/emails are never copied) and/or
   * reach-out timestamps.
   */
  trustedContacts?: unknown[];
  emergencyContacts?: unknown[] | { contacts?: unknown[] } | null;
  reachOuts?: ({ date?: string; createdAt?: number; at?: number } | number)[];
}

function learningEntries(
  input: BuildAllDataInput['learningProgress'],
): ReportLearning[] {
  const out: ReportLearning[] = [];
  const push = (refId: string, raw: Record<string, unknown>) => {
    const mcq = (raw.mcq ?? {}) as Record<string, unknown>;
    const date =
      asDate(raw.date) ||
      dateKeyOf(asNum(raw.updatedAt) ?? asNum(raw.createdAt) ?? 0);
    if (!refId || !date) return;
    out.push({
      date,
      refId,
      sectionsRead:
        asNum(raw.sectionsRead) ??
        (Array.isArray(raw.readSectionIds) ? raw.readSectionIds.length : null),
      mcqRounds: asNum(raw.mcqRounds) ?? asNum(mcq.rounds),
      bestScore: asNum(raw.bestScore) ?? asNum(mcq.bestScore),
      bestTotal: asNum(raw.bestTotal) ?? asNum(mcq.bestTotal),
    });
  };
  if (Array.isArray(input)) {
    for (const e of asArray(input)) {
      push(asStr(e.refId) || asStr(e.docId), e as Record<string, unknown>);
    }
  } else if (input && typeof input === 'object' && input.docs) {
    for (const [docId, doc] of Object.entries(input.docs)) {
      if (doc && typeof doc === 'object') {
        push(docId, doc as Record<string, unknown>);
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function canonicalByDate<T extends { id: string; date: string; stamp: number }>(
  rows: T[],
  deterministicId: (date: string) => string,
): T[] {
  const byDate = new Map<string, T>();
  for (const row of rows) {
    const cur = byDate.get(row.date);
    if (
      !cur ||
      row.stamp > cur.stamp ||
      (row.stamp === cur.stamp && row.id === deterministicId(row.date))
    ) {
      byDate.set(row.date, row);
    }
  }
  return [...byDate.values()];
}

export function buildAllData(
  input: BuildAllDataInput,
  lang: Lang = 'en',
): AllReportData {
  const src = input ?? {};
  const notes: ReportNote[] = [
    ...asArray(src.thoughtRecords).map((r) => thoughtRecordToNote(r, lang)),
    ...asArray(src.faithNotes).map((n) => ({
      date: dateKeyOf(n.createdAt),
      kind: 'faith' as NoteKind,
      subkind: asStr(n.kind) || undefined,
      text: asStr(n.text),
    })),
    ...asArray(src.reflections).map((n) => ({
      date: dateKeyOf(n.createdAt),
      kind: 'reflection' as NoteKind,
      subkind: asStr(n.kind) || undefined,
      text: asStr(n.text),
    })),
  ]
    .filter((n) => n.date && n.text.trim())
    .sort((a, b) => a.date.localeCompare(b.date));

  const chatByDate = new Map<string, ReportChatDay>();
  for (const m of asArray(src.chatMessages)) {
    const date = dateKeyOf(m.createdAt);
    if (!date) continue;
    const day = chatByDate.get(date) ?? { date, user: 0, assistant: 0 };
    if (m.role === 'user') day.user += 1;
    else if (m.role === 'assistant') day.assistant += 1;
    chatByDate.set(date, day);
  }

  const reachOutDates = (Array.isArray(src.reachOuts) ? src.reachOuts : [])
    .map((r) =>
      typeof r === 'number'
        ? dateKeyOf(r)
        : asDate(r?.date) ||
          dateKeyOf(asNum(r?.createdAt) ?? asNum(r?.at) ?? 0),
    )
    .filter(Boolean)
    .sort();
  const emergencyCount = Array.isArray(src.emergencyContacts)
    ? src.emergencyContacts.length
    : Array.isArray(src.emergencyContacts?.contacts)
      ? src.emergencyContacts.contacts.length
      : 0;

  return {
    notes,
    trackerEpisodes: asArray(src.episodes)
      .map((e) => ({
        id: typeof e.id === 'string' ? e.id : undefined,
        date:
          asDate(e.localDate) ||
          asDate(e.linkedCheckinDate) ||
          dateKeyOf(e.createdAt),
        linkedCheckinDate: asDate(e.linkedCheckinDate) || undefined,
        source: asStr(e.source) || undefined,
        intensity: asNum(e.intensity) ?? 0,
        symptoms: asStrArr(e.symptoms),
        context: asStr(e.context),
        afterwards: asStr(e.afterwards),
        classification: asStr(e.classification),
        minutesToNormal: asNum(e.minutesToNormal),
        // Check-in-derived rows carry the check-in's creation time,
        // not the episode's time — hour stays honestly unknown.
        hour:
          e.source === 'checkin' || !asNum(e.createdAt)
            ? null
            : new Date(e.createdAt).getHours(),
      }))
      .filter((e) => e.date)
      .sort((a, b) => a.date.localeCompare(b.date)),
    // One canonical entry per local date (latest updatedAt wins,
    // deterministic check-in doc wins ties — same rule as
    // canonicalData.canonicalSleepByDate/canonicalMoodByDate), so
    // duplicate docs for a day cannot inflate counts/means. Corrupt
    // sleep rows are dropped, not counted as 0 hours.
    sleepLogs: canonicalByDate(
      asArray(src.sleepLogs)
        .map((sl) => ({
          id: asStr((sl as { id?: unknown }).id),
          date:
            asDate(sl.date) ||
            asDate((sl as { localDate?: unknown }).localDate),
          hours: asNum(sl.hours),
          quality: asStr(sl.quality),
          stamp:
            asNum((sl as { updatedAt?: unknown }).updatedAt) ??
            asNum(sl.createdAt) ??
            0,
        }))
        .filter(
          (sl): sl is typeof sl & { hours: number } =>
            Boolean(sl.date) &&
            sl.hours !== null &&
            sl.hours > 0 &&
            sl.hours <= 24,
        ),
      (date) => `sleep_${date}`,
    )
      .map(({ date, hours, quality }) => ({ date, hours, quality }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    moodLogs: canonicalByDate(
      asArray(src.moodLogs)
        .map((m) => ({
          id: asStr((m as { id?: unknown }).id),
          date:
            asDate((m as { localDate?: unknown }).localDate) ||
            asDate((m as { linkedCheckinDate?: unknown }).linkedCheckinDate) ||
            dateKeyOf(m.createdAt),
          mood: asStr(m.mood),
          stamp:
            asNum((m as { updatedAt?: unknown }).updatedAt) ??
            asNum(m.createdAt) ??
            0,
        }))
        .filter((m) => m.date && m.mood),
      (date) => `mood_${date}`,
    )
      .map(({ date, mood }) => ({ date, mood }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    drama: asArray(src.drama)
      .filter((d) => asDate(d.date))
      .sort((a, b) => a.date.localeCompare(b.date)),
    practice: asArray(src.practiceSessions)
      .map((ps) => ({
        date: asDate(ps.practicedOn) || dateKeyOf(ps.createdAt),
        techniqueId: asStr(ps.techniqueId),
        kind: ps.kind,
        minutes: asNum(ps.minutes),
      }))
      .filter((ps) => ps.date)
      .sort((a, b) => a.date.localeCompare(b.date)),
    exposure: asArray(src.exposureSteps)
      .sort((a, b) => (asNum(a.order) ?? 0) - (asNum(b.order) ?? 0))
      .map((st) => {
        const attempts = asArray(st.attempts)
          .map((a) => ({
            date: dateKeyOf(a.at),
            before: asNum(a.before) ?? 0,
            after: asNum(a.after) ?? 0,
          }))
          .filter((a) => a.date)
          .sort((a, b) => a.date.localeCompare(b.date));
        return {
          title: asStr(st.title),
          fear: asNum(st.fear) ?? 0,
          order: asNum(st.order) ?? 0,
          createdDate: dateKeyOf(st.createdAt),
          attempts,
          attemptsTotal: attempts.length,
        };
      }),
    chatDays: [...chatByDate.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    learning: learningEntries(src.learningProgress),
    games: [
      // Signed-in game sessions arrive as practiceSessions kind 'game'
      // (#345); they also stay in `practice` above, so the practice
      // total includes them exactly once.
      ...asArray(src.practiceSessions)
        .filter((ps) => ps.kind === 'game')
        .map((ps) => ({
          date: asDate(ps.practicedOn) || dateKeyOf(ps.createdAt),
          gameId: asStr(ps.techniqueId).replace(/^game-/, ''),
          minutes: asNum(ps.minutes),
        })),
      // Guest/separately logged rounds. Callers must not pass the same
      // signed-in rounds here as well (DailyCheckIn passes guest only).
      ...asArray(src.calmGames).map((g) => ({
        date:
          asDate(g.date) ||
          asDate(g.practicedOn) ||
          dateKeyOf(g.createdAt ?? 0),
        gameId: (asStr(g.gameId) || asStr(g.techniqueId)).replace(
          /^game-/,
          '',
        ),
        minutes: asNum(g.minutes),
      })),
    ]
      .filter((g) => g.date && g.gameId)
      .sort((a, b) => a.date.localeCompare(b.date)),
    supportNetwork: {
      trustedContacts: Array.isArray(src.trustedContacts)
        ? src.trustedContacts.length
        : 0,
      emergencyContacts: emergencyCount,
      reachOutDates,
      reachOutTotal: reachOutDates.length,
    },
  };
}

/** Calendar-period filter (inclusive), same window as the report. */
export function filterAllData(
  data: AllReportData,
  start: string,
  end: string,
): AllReportData {
  const inP = (d: string) => d >= start && d <= end;
  return {
    notes: (data.notes ?? []).filter((n) => inP(n.date)),
    trackerEpisodes: (data.trackerEpisodes ?? []).filter((e) => inP(e.date)),
    sleepLogs: (data.sleepLogs ?? []).filter((s) => inP(s.date)),
    moodLogs: (data.moodLogs ?? []).filter((m) => inP(m.date)),
    drama: (data.drama ?? []).filter((d) => inP(d.date)),
    practice: (data.practice ?? []).filter((p) => inP(p.date)),
    // A ladder step belongs to the period if it was created then or
    // practised then; attempts are narrowed to the period, with the
    // all-time attempt count kept for honest wording.
    exposure: (data.exposure ?? [])
      .map((s) => ({ ...s, attempts: s.attempts.filter((a) => inP(a.date)) }))
      .filter((s) => inP(s.createdDate) || s.attempts.length > 0),
    chatDays: (data.chatDays ?? []).filter((c) => inP(c.date)),
    learning: (data.learning ?? []).filter((l) => inP(l.date)),
    games: (data.games ?? []).filter((g) => inP(g.date)),
    // Contact counts describe the current network (not period-bound);
    // reach-out dates are narrowed to the period, total kept honest.
    supportNetwork: data.supportNetwork
      ? {
          ...data.supportNetwork,
          reachOutDates: data.supportNetwork.reachOutDates.filter(inP),
        }
      : undefined,
  };
}

export const hasAnyData = (d: AllReportData): boolean =>
  d.notes.length +
    d.trackerEpisodes.length +
    d.sleepLogs.length +
    d.moodLogs.length +
    d.drama.length +
    (d.practice?.length ?? 0) +
    (d.exposure?.length ?? 0) +
    (d.chatDays?.length ?? 0) +
    (d.learning?.length ?? 0) +
    (d.games?.length ?? 0) +
    (d.supportNetwork?.reachOutDates.length ?? 0) >
  0;

const STOP = new Set(
  (
    'situation thought evidence alternative balanced response next action automatic ' +
    'the and for with that this from have has had was were are is it in on at to of a an i my me we you they he she ' +
    'ami amar amr tumi tar tara hoy hobe chilo ache nai na ki ke ko kore korbo jonne jonno theke diye niye ' +
    'আমি আমার তুমি তার তারা হয় হবে ছিল আছে নাই না কি কে করে জন্য থেকে দিয়ে নিয়ে ' +
    'পরিস্থিতি ভাবনা পরের ধাপ স্বয়ংক্রিয় পক্ষে প্রমাণ বিপক্ষে বিকল্প ভারসাম্যপূর্ণ সাড়া পরবর্তী পদক্ষেপ'
  ).split(/\s+/),
);

/** Simple repeated-word counts across notes (honest, no interpretation). */
export function noteKeywords(notes: ReportNote[], top = 8): [string, number][] {
  const counts = new Map<string, number>();
  for (const n of asArray(notes)) {
    if (typeof n.text !== 'string') continue;
    const words = new Set(
      n.text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !STOP.has(w)),
    );
    words.forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1));
  }
  return [...counts.entries()]
    .filter(([, v]) => v >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top);
}

export function topCounts(values: string[], top = 5): [string, number][] {
  const counts = new Map<string, number>();
  (Array.isArray(values) ? values : [])
    .filter((v) => typeof v === 'string' && v)
    .forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, top);
}

export const mean = (xs: number[]): number | null => {
  const clean = (Array.isArray(xs) ? xs : []).filter(
    (x) => typeof x === 'number' && Number.isFinite(x),
  );
  return clean.length ? clean.reduce((a, b) => a + b, 0) / clean.length : null;
};
