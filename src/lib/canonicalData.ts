/**
 * Canonical data rules shared by Daily Check-in, the Episode tracker,
 * sleep/mood logs and (via the exported helpers) the report.
 *
 * The one-source-of-truth decisions:
 * - Episodes are canonical for panic. A check-in that says "panic
 *   today" auto-logs ONE deterministic episode `checkin_{date}` with
 *   source/localDate/timezone/linkedCheckinDate; editing or removing
 *   panic in the check-in updates/removes that linked episode. If a
 *   manual tracker episode already exists that day, the check-in
 *   links to it instead of creating a second record — manual entry in
 *   both places never double-counts.
 * - A tracker episode shows in the check-in as a derived summary;
 *   no check-in record is fabricated for it.
 * - Classification 'no' / 'unsure' is NEVER counted as panic. Only
 *   'yes' counts, everywhere. (Report counting lives in src/report;
 *   it should use isPanicEpisode / countPanicEpisodes / dedupeEpisodes
 *   from here so the rule cannot drift.)
 * - Sleep: one canonical entry per local date. The check-in writes
 *   deterministic `sleep_{date}`; the sleep card's manual entries are
 *   reconciled by updatedAt (latest wins), corrections update the
 *   same document instead of appending duplicates.
 * - Mood: one canonical entry per local date, deterministic
 *   `mood_{date}` from the check-in (0–10 score + label); dashboard
 *   one-tap moods are reconciled the same way.
 */
import {
  emptyTime,
  localDateKey,
  type DailyCheckIn,
  type PanicFields,
} from './checkin';
import type {
  Episode,
  EpisodeClassification,
  MoodLog,
  SleepLog,
  WithId,
} from '../types';

/* ------------------------------------------------------------------ */
/* Episodes                                                            */
/* ------------------------------------------------------------------ */

export type EpisodeSource = 'tracker' | 'checkin';

/** Episode document as stored now (older docs may lack the new fields). */
export interface CanonicalEpisode extends Episode {
  source?: EpisodeSource;
  /** Local calendar day the episode belongs to (YYYY-MM-DD). */
  localDate?: string;
  timezone?: string;
  /** Set when this episode is the one a daily check-in refers to. */
  linkedCheckinDate?: string;
  /** Snapshot of the check-in panic fields that produced this episode. */
  checkinPanic?: PanicFields;
  updatedAt?: number;
}

export type EpisodeWithId = WithId<CanonicalEpisode>;

export const checkinEpisodeId = (date: string): string => `checkin_${date}`;
export const sleepLogId = (date: string): string => `sleep_${date}`;
export const moodLogId = (date: string): string => `mood_${date}`;

export const localTimezone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  } catch {
    return 'local';
  }
};

/* Corrupt-row guards: stored/imported records with missing or
 * wrong-typed fields degrade to missing, never crash sync/report. */
const asList = <T>(v: readonly T[] | undefined | null): T[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
const asText = (v: unknown): string => (typeof v === 'string' ? v : '');
const asFinite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const stampOf = (r: { createdAt?: unknown; updatedAt?: unknown }): number =>
  asFinite(r.updatedAt) ?? asFinite(r.createdAt) ?? 0;

/** The ONLY panic-counting rule: classification must be exactly 'yes'. */
export const isPanicEpisode = (e: Pick<Episode, 'classification'>): boolean =>
  e.classification === 'yes';

export const countPanicEpisodes = (
  episodes: readonly Pick<Episode, 'classification'>[],
): number => asList(episodes).filter(isPanicEpisode).length;

/** Local date an episode belongs to, from its fields or createdAt. */
export function episodeLocalDate(e: CanonicalEpisode): string {
  if (typeof e?.localDate === 'string' && e.localDate) return e.localDate;
  if (typeof e?.linkedCheckinDate === 'string' && e.linkedCheckinDate) {
    return e.linkedCheckinDate;
  }
  const at = asFinite(e?.createdAt);
  return at && at > 0 ? localDateKey(new Date(at)) : '';
}

/**
 * De-duplicate an episode list for counting/display: same document id
 * once, and a check-in-linked episode plus the deterministic
 * checkin_{date} document for the same date collapse to one (the
 * linked/manual record wins, it carries the richer detail). Distinct
 * manual episodes on the same day are kept — two attacks in a day
 * are two episodes.
 */
export function dedupeEpisodes(
  episodes: readonly EpisodeWithId[],
): EpisodeWithId[] {
  const byId = new Map<string, EpisodeWithId>();
  for (const e of asList(episodes)) {
    if (typeof e.id !== 'string' || !e.id) continue;
    const cur = byId.get(e.id);
    if (!cur || stampOf(e) >= stampOf(cur)) {
      byId.set(e.id, e);
    }
  }
  const list = [...byId.values()];
  const linkedDates = new Set(
    list
      .filter(
        (e) =>
          e.linkedCheckinDate && e.id !== checkinEpisodeId(e.linkedCheckinDate),
      )
      .map((e) => e.linkedCheckinDate as string),
  );
  return list.filter(
    (e) =>
      !(
        e.linkedCheckinDate &&
        e.id === checkinEpisodeId(e.linkedCheckinDate) &&
        linkedDates.has(e.linkedCheckinDate)
      ),
  );
}

/** Panic episodes (classification 'yes' only), de-duplicated. */
export const panicEpisodes = (
  episodes: readonly EpisodeWithId[],
): EpisodeWithId[] => dedupeEpisodes(episodes).filter(isPanicEpisode);

/** The episode a check-in date is linked to, if any. */
export function linkedEpisodeForDate(
  episodes: readonly EpisodeWithId[],
  date: string,
): EpisodeWithId | undefined {
  const deduped = dedupeEpisodes(episodes);
  return (
    deduped.find((e) => e.linkedCheckinDate === date) ??
    deduped.find((e) => e.id === checkinEpisodeId(date))
  );
}

/** Build the canonical episode document from check-in panic fields. */
export function episodeFromCheckin(
  checkin: Pick<DailyCheckIn, 'date' | 'panic' | 'anxietyPeak' | 'createdAt'>,
  now: number,
  existing?: EpisodeWithId,
): CanonicalEpisode {
  const p = (checkin?.panic ?? {}) as PanicFields;
  const sensation = asText(p.sensation).trim();
  const symptoms = sensation ? [sensation] : [];
  const contextParts = [
    asText(p.place).trim(),
    asText(p.fearedThought).trim(),
  ].filter(Boolean);
  return {
    symptoms:
      existing &&
      existing.source !== 'checkin' &&
      Array.isArray(existing.symptoms) &&
      existing.symptoms.length
        ? existing.symptoms
        : symptoms,
    intensity: clampIntensity(
      asFinite(p.intensity) ??
        asFinite(checkin?.anxietyPeak) ??
        asFinite(existing?.intensity) ??
        5,
    ),
    context: contextParts.join(' — ') || asText(existing?.context),
    afterwards: asText(p.whatHelped).trim() || asText(existing?.afterwards),
    classification: 'yes',
    minutesToNormal:
      asFinite(p.minutesToNormal) ?? asFinite(existing?.minutesToNormal),
    createdAt:
      asFinite(existing?.createdAt) ?? asFinite(checkin?.createdAt) ?? now,
    updatedAt: now,
    source: existing?.source ?? 'checkin',
    localDate: checkin.date,
    timezone: localTimezone(),
    linkedCheckinDate: checkin.date,
    checkinPanic: { ...p, hadEpisode: true },
  };
}

export const clampIntensity = (v: number): number =>
  Math.min(10, Math.max(1, Math.round(asFinite(v) ?? 5)));

/**
 * What saving a check-in must do to the episodes collection.
 * - 'upsert': write `episode` at `id` (deterministic, idempotent).
 * - 'delete': panic was removed and the linked episode was created
 *   by the check-in, so it goes away with it.
 * - 'unlink': panic was removed but the linked episode is a manual
 *   tracker record — keep the record, drop only the linkage.
 * - 'none': nothing to do.
 */
export type EpisodeSyncAction =
  | {
      kind: 'upsert';
      id: string;
      episode: CanonicalEpisode;
      /** Deterministic checkin_{date} duplicate replaced by linking
       *  the manual record instead (P1-1 double-count). */
      alsoDelete?: string[];
    }
  | {
      kind: 'delete';
      id: string;
      /** Hidden duplicates (checkin_{date} shadowed by a manual linked
       *  record) that must go too, or the deleted panic resurrects. */
      alsoDelete?: string[];
      alsoUnlink?: { id: string; episode: CanonicalEpisode }[];
    }
  | {
      kind: 'unlink';
      id: string;
      episode: CanonicalEpisode;
      alsoDelete?: string[];
      alsoUnlink?: { id: string; episode: CanonicalEpisode }[];
    }
  | { kind: 'none' };

const unlinkFields = (e: EpisodeWithId, now: number): CanonicalEpisode => {
  const { linkedCheckinDate: _l, checkinPanic: _c, id: _id, ...fields } = e;
  return { ...fields, updatedAt: now };
};

export function planEpisodeSync(
  checkin: DailyCheckIn,
  episodes: readonly EpisodeWithId[],
  now: number,
): EpisodeSyncAction {
  const linked = linkedEpisodeForDate(episodes, checkin.date);
  if (checkin?.panic?.hadEpisode) {
    if (linked) {
      // Check-in created checkin_{date} first and the same attack was
      // then logged in the tracker as an unlinked manual episode:
      // link the manual record (richer detail) and delete the
      // deterministic duplicate, or every surface counts 2 (P1-1).
      if (
        linked.id === checkinEpisodeId(checkin.date) ||
        linked.source === 'checkin'
      ) {
        const manual = dedupeEpisodes(episodes)
          .filter(
            (e) =>
              e.id !== linked.id &&
              isPanicEpisode(e) &&
              episodeLocalDate(e) === checkin.date &&
              !e.linkedCheckinDate,
          )
          .sort((a, b) => stampOf(a) - stampOf(b))[0];
        if (manual) {
          return {
            kind: 'upsert',
            id: manual.id,
            episode: episodeFromCheckin(checkin, now, manual),
            alsoDelete: [linked.id],
          };
        }
      }
      return {
        kind: 'upsert',
        id: linked.id,
        episode: episodeFromCheckin(checkin, now, linked),
      };
    }
    // Manual tracker panic already logged that day: link to the
    // earliest one instead of creating a duplicate checkin episode.
    const manual = dedupeEpisodes(episodes)
      .filter(
        (e) =>
          isPanicEpisode(e) &&
          episodeLocalDate(e) === checkin.date &&
          !e.linkedCheckinDate,
      )
      .sort((a, b) => stampOf(a) - stampOf(b))[0];
    if (manual) {
      return {
        kind: 'upsert',
        id: manual.id,
        episode: episodeFromCheckin(checkin, now, manual),
      };
    }
    return {
      kind: 'upsert',
      id: checkinEpisodeId(checkin.date),
      episode: episodeFromCheckin(checkin, now),
    };
  }
  if (!linked) return { kind: 'none' };
  // Every record linked to this date, including the hidden
  // checkin_{date} duplicate dedupeEpisodes shadows behind a manual
  // linked record: acting on only the visible one lets the hidden
  // copy become the linked episode again after delete/unlink.
  const allLinked = asList(episodes).filter(
    (e) =>
      e.id !== linked.id &&
      (e.linkedCheckinDate === checkin.date ||
        e.id === checkinEpisodeId(checkin.date)),
  );
  const alsoDelete = allLinked
    .filter(
      (e) => e.source === 'checkin' || e.id === checkinEpisodeId(checkin.date),
    )
    .map((e) => e.id);
  const alsoUnlink = allLinked
    .filter((e) => !alsoDelete.includes(e.id))
    .map((e) => ({ id: e.id, episode: unlinkFields(e, now) }));
  const extras = {
    ...(alsoDelete.length ? { alsoDelete } : {}),
    ...(alsoUnlink.length ? { alsoUnlink } : {}),
  };
  if (
    linked.source === 'checkin' ||
    linked.id === checkinEpisodeId(checkin.date)
  ) {
    return { kind: 'delete', id: linked.id, ...extras };
  }
  return {
    kind: 'unlink',
    id: linked.id,
    episode: unlinkFields(linked, now),
    ...extras,
  };
}

/**
 * Second-device wipe guard: local check-ins last touched at/before a
 * delete-all wipe (settings/dataTombstones.wipedAt) that are no
 * longer in the cloud were deleted by that wipe — a stale device
 * must drop them, not merge/re-upload them. Rows still in the cloud
 * (recreated or re-imported after the wipe) and rows edited after
 * the wipe are kept.
 */
export function dropPreWipeCheckins(
  local: readonly DailyCheckIn[],
  cloudDates: ReadonlySet<string>,
  wipedAt: number,
): DailyCheckIn[] {
  if (!wipedAt || wipedAt <= 0) return [...local];
  return asList(local).filter(
    (c) => cloudDates.has(c.date) || (c.updatedAt ?? 0) > wipedAt,
  );
}

/**
 * Derived check-in summary for one date, from canonical episodes.
 * Shown in DailyCheckIn / EpisodeTracker; never writes a check-in.
 */
export interface DerivedDaySummary {
  date: string;
  /** Panic episodes that day (classification 'yes', de-duplicated). */
  panicCount: number;
  /** Episodes logged that day that are NOT counted as panic. */
  notPanicCount: number;
  /** True when the day's panic came from the check-in itself. */
  fromCheckin: boolean;
  /** True when a tracker episode exists but no check-in panic does. */
  trackerOnly: boolean;
  maxIntensity: number | null;
}

export function derivedDaySummary(
  episodes: readonly EpisodeWithId[],
  date: string,
  checkin?: Pick<DailyCheckIn, 'panic'> | null,
): DerivedDaySummary {
  const thatDay = dedupeEpisodes(episodes).filter(
    (e) => episodeLocalDate(e) === date,
  );
  const panic = thatDay.filter(isPanicEpisode);
  return {
    date,
    panicCount: panic.length,
    notPanicCount: thatDay.length - panic.length,
    fromCheckin: panic.some(
      (e) => e.source === 'checkin' || e.linkedCheckinDate === date,
    ),
    trackerOnly: panic.length > 0 && !checkin?.panic.hadEpisode,
    maxIntensity: panic.length
      ? Math.max(...panic.map((e) => asFinite(e.intensity) ?? 0))
      : null,
  };
}

/**
 * Panic fields to show in the check-in draft for a date: the linked
 * episode is canonical, so if it is newer than the check-in (edited
 * in the tracker), its snapshot wins; a linked episode reclassified
 * to 'no'/'unsure' means the check-in no longer claims a panic.
 */
export function panicFieldsForDraft(
  checkin: DailyCheckIn | undefined,
  episodes: readonly EpisodeWithId[],
  date: string,
): PanicFields | null {
  const linked = linkedEpisodeForDate(episodes, date);
  if (!linked) return null;
  if (!isPanicEpisode(linked)) {
    return {
      hadEpisode: false,
      caffeine: '',
      place: '',
      sensation: '',
      fearedThought: '',
      beliefPeak: null,
      beliefAfter: null,
      avoidance: '',
      whatHelped: '',
      intensity: null,
      minutesToNormal: null,
    };
  }
  const episodeNewer = stampOf(linked) >= (asFinite(checkin?.updatedAt) ?? 0);
  if (linked.checkinPanic && episodeNewer) {
    return { ...linked.checkinPanic, hadEpisode: true };
  }
  if (checkin?.panic.hadEpisode) return null; // check-in copy is current
  // Tracker-only panic: derive editable fields from the episode so
  // saving the check-in links/updates it instead of duplicating.
  return {
    hadEpisode: true,
    caffeine: '',
    place: asText(linked.context),
    sensation: (Array.isArray(linked.symptoms) ? linked.symptoms : [])
      .filter((x) => typeof x === 'string')
      .join(', '),
    fearedThought: '',
    beliefPeak: null,
    beliefAfter: null,
    avoidance: '',
    whatHelped: asText(linked.afterwards),
    intensity: asFinite(linked.intensity),
    minutesToNormal: asFinite(linked.minutesToNormal),
  };
}

/* ------------------------------------------------------------------ */
/* Sleep                                                               */
/* ------------------------------------------------------------------ */

export type SleepQuality = SleepLog['quality'];

export interface CanonicalSleepLog extends Omit<SleepLog, 'quality'> {
  quality: SleepQuality;
  source?: 'sleep-log' | 'checkin';
  localDate?: string;
  timezone?: string;
  linkedCheckinDate?: string;
  updatedAt?: number;
}

export type SleepLogWithId = WithId<CanonicalSleepLog>;

const stamp = (r: { createdAt: number; updatedAt?: number }): number =>
  stampOf(r);

/**
 * One canonical sleep entry per date: latest updatedAt wins, the
 * deterministic check-in document wins ties. Manual duplicates from
 * before deterministic ids collapse instead of double-counting.
 */
export function canonicalSleepByDate(
  logs: readonly SleepLogWithId[],
): Map<string, SleepLogWithId> {
  const byDate = new Map<string, SleepLogWithId>();
  for (const log of asList(logs)) {
    const date = log.date || log.localDate;
    if (!date) continue;
    const cur = byDate.get(date);
    if (
      !cur ||
      stamp(log) > stamp(cur) ||
      (stamp(log) === stamp(cur) && log.id === sleepLogId(date))
    ) {
      byDate.set(date, log);
    }
  }
  return byDate;
}

export function sleepDocFromCheckin(
  checkin: Pick<
    DailyCheckIn,
    'date' | 'sleepHours' | 'sleepQuality' | 'createdAt'
  >,
  now: number,
  existing?: SleepLogWithId,
): CanonicalSleepLog {
  return {
    date: checkin.date,
    hours: checkin.sleepHours,
    quality: checkin.sleepQuality ?? existing?.quality ?? 'okay',
    createdAt: existing?.createdAt ?? checkin.createdAt ?? now,
    updatedAt: now,
    source: 'checkin',
    localDate: checkin.date,
    timezone: localTimezone(),
    linkedCheckinDate: checkin.date,
  };
}

/* ------------------------------------------------------------------ */
/* Mood                                                                */
/* ------------------------------------------------------------------ */

export type MoodLabel = MoodLog['mood'];

export interface CanonicalMoodLog extends MoodLog {
  /** 0–10 score when it came from (or was mapped for) the check-in. */
  score?: number;
  source?: 'dashboard' | 'checkin';
  localDate?: string;
  timezone?: string;
  linkedCheckinDate?: string;
  updatedAt?: number;
}

export type MoodLogWithId = WithId<CanonicalMoodLog>;

/** Label → 0–10, matching ProgressTrendChart's 1–5 ordering ×2. */
export const MOOD_LABEL_SCORE: Record<MoodLabel, number> = {
  low: 2,
  tense: 4,
  anxious: 6,
  okay: 8,
  calm: 10,
};

export function moodLabelForScore(score: number): MoodLabel {
  const s = asFinite(score) ?? 6;
  if (s < 3) return 'low';
  if (s < 5) return 'tense';
  if (s < 7) return 'anxious';
  if (s < 9) return 'okay';
  return 'calm';
}

export const moodScoreOf = (log: CanonicalMoodLog): number =>
  asFinite(log?.score) ?? MOOD_LABEL_SCORE[log?.mood] ?? 6;

export function moodLocalDate(log: CanonicalMoodLog): string {
  if (typeof log?.localDate === 'string' && log.localDate) return log.localDate;
  if (typeof log?.linkedCheckinDate === 'string' && log.linkedCheckinDate) {
    return log.linkedCheckinDate;
  }
  const at = asFinite(log?.createdAt);
  return at && at > 0 ? localDateKey(new Date(at)) : '';
}

/** One canonical mood entry per date (latest wins, deterministic ties). */
export function canonicalMoodByDate(
  logs: readonly MoodLogWithId[],
): Map<string, MoodLogWithId> {
  const byDate = new Map<string, MoodLogWithId>();
  for (const log of asList(logs)) {
    const date = moodLocalDate(log);
    const cur = byDate.get(date);
    if (
      !cur ||
      stamp(log) > stamp(cur) ||
      (stamp(log) === stamp(cur) && log.id === moodLogId(date))
    ) {
      byDate.set(date, log);
    }
  }
  return byDate;
}

export function moodDocFromCheckin(
  checkin: Pick<DailyCheckIn, 'date' | 'mood' | 'createdAt'>,
  now: number,
  existing?: MoodLogWithId,
): CanonicalMoodLog | null {
  if (checkin.mood === null || checkin.mood === undefined) return null;
  return {
    mood: moodLabelForScore(checkin.mood),
    score: checkin.mood,
    createdAt: existing?.createdAt ?? checkin.createdAt ?? now,
    updatedAt: now,
    source: 'checkin',
    localDate: checkin.date,
    timezone: localTimezone(),
    linkedCheckinDate: checkin.date,
  };
}

/* ------------------------------------------------------------------ */
/* Check-in draft merging (stale draft vs newer cloud)                 */
/* ------------------------------------------------------------------ */

const eq = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Merge a dirty draft (edited from `base`) onto a newer saved
 * version: fields the user changed win, everything else takes the
 * newer version. A stale draft therefore never blank-overwrites
 * newer cloud data, and the user's edits are not thrown away.
 */
export function mergeCheckinDraft(
  base: DailyCheckIn,
  draft: DailyCheckIn,
  newer: DailyCheckIn,
): DailyCheckIn {
  const safe = (c: DailyCheckIn): DailyCheckIn =>
    ({
      ...blankCheckIn(typeof c?.date === 'string' ? c.date : ''),
      ...(c ?? {}),
      time: { ...emptyTime(), ...(c?.time ?? {}) },
      followUps: { ...(c?.followUps ?? {}) },
      egogram: { ...(c?.egogram ?? {}) },
      panic: { ...blankCheckIn('').panic, ...(c?.panic ?? {}) },
    }) as DailyCheckIn;
  base = safe(base);
  draft = safe(draft);
  newer = safe(newer);
  const out: DailyCheckIn = { ...newer };
  const scalarKeys = [
    'sleepHours',
    'sleepQuality',
    'mood',
    'anxietyAvg',
    'anxietyPeak',
    'anxietyNow',
    'note',
  ] as const;
  for (const k of scalarKeys) {
    if (!eq(draft[k], base[k])) {
      (out as unknown as Record<string, unknown>)[k] = draft[k];
    }
  }
  out.time = { ...newer.time };
  for (const k of Object.keys(draft.time) as (keyof typeof draft.time)[]) {
    if (draft.time[k] !== base.time[k]) out.time[k] = draft.time[k];
  }
  out.followUps = { ...newer.followUps };
  for (const k of new Set([
    ...Object.keys(base.followUps),
    ...Object.keys(draft.followUps),
  ]) as Set<keyof typeof draft.followUps>) {
    if (!eq(draft.followUps[k], base.followUps[k])) {
      if (draft.followUps[k] === undefined) delete out.followUps[k];
      else out.followUps[k] = draft.followUps[k];
    }
  }
  out.egogram = { ...newer.egogram };
  for (const k of new Set([
    ...Object.keys(base.egogram),
    ...Object.keys(draft.egogram),
  ])) {
    if (!eq(draft.egogram[k], base.egogram[k])) {
      if (draft.egogram[k] === undefined) delete out.egogram[k];
      else out.egogram[k] = draft.egogram[k];
    }
  }
  out.panic = { ...newer.panic };
  for (const k of Object.keys(draft.panic) as (keyof PanicFields)[]) {
    if (!eq(draft.panic[k], base.panic[k])) {
      (out.panic as unknown as Record<string, unknown>)[k] = draft.panic[k];
    }
  }
  out.date = newer.date;
  out.createdAt = newer.createdAt;
  // Provenance (#500): the earliest known first-logged time wins,
  // so editing a backfilled day never rewrites when it was logged.
  const loggedCandidates = [base, draft, newer]
    .map((c) => c.loggedAt ?? c.createdAt)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (loggedCandidates.length) out.loggedAt = Math.min(...loggedCandidates);
  else delete out.loggedAt;
  out.updatedAt = Math.max(
    asFinite(newer.updatedAt) ?? 0,
    asFinite(draft.updatedAt) ?? 0,
  );
  return out;
}

/** A blank check-in draft for a date (sleep default is display-only). */
export function blankCheckIn(date: string, now = Date.now()): DailyCheckIn {
  return {
    date,
    sleepHours: 7,
    time: emptyTime(),
    followUps: {},
    egogram: {},
    mood: null,
    anxietyAvg: null,
    anxietyPeak: null,
    anxietyNow: null,
    panic: {
      hadEpisode: false,
      caffeine: '',
      place: '',
      sensation: '',
      fearedThought: '',
      beliefPeak: null,
      beliefAfter: null,
      avoidance: '',
      whatHelped: '',
      intensity: null,
      minutesToNormal: null,
    },
    note: '',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Is this draft still just the blank defaults (#317)? Date,
 * timestamps and timezone never count as content. Anything the user
 * actually entered does — including explicit zeroes (mood/anxiety 0,
 * an egogram answer of 0 or "didn't come up", panic belief/intensity/
 * minutes of 0) and sleep the user touched even if it is back at the
 * 7h display default. Whitespace-only text does not count.
 */
export function isBlankCheckInDraft(
  draft: DailyCheckIn,
  options: { sleepTouched?: boolean } = {},
): boolean {
  if (!draft) return true;
  const blank = blankCheckIn(draft.date ?? '');
  const text = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  const num = (v: unknown) => typeof v === 'number' && !Number.isNaN(v);
  if (text(draft.note)) return false;
  if (options.sleepTouched) return false;
  if (num(draft.sleepHours) && draft.sleepHours !== blank.sleepHours)
    return false;
  if (draft.sleepQuality) return false;
  if (Object.values(draft.time ?? {}).some((v) => num(v) && v !== 0))
    return false;
  if (Object.values(draft.followUps ?? {}).some(text)) return false;
  // Any egogram key is an explicit answer: 0 counts, and so does the
  // explicit null from "Didn't come up today" (blank has no keys).
  if (Object.keys(draft.egogram ?? {}).length > 0) return false;
  if (
    num(draft.mood) ||
    num(draft.anxietyAvg) ||
    num(draft.anxietyPeak) ||
    num(draft.anxietyNow)
  )
    return false;
  const panic = draft.panic ?? blank.panic;
  if (panic.hadEpisode) return false;
  if (
    text(panic.caffeine) ||
    text(panic.place) ||
    text(panic.sensation) ||
    text(panic.fearedThought) ||
    text(panic.avoidance) ||
    text(panic.whatHelped)
  )
    return false;
  if (num(panic.beliefPeak) || num(panic.beliefAfter)) return false;
  if (num(panic.intensity) || num(panic.minutesToNormal)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Idempotent migration planning                                       */
/* ------------------------------------------------------------------ */

export interface MigrationWrite {
  collection: 'episodes' | 'sleepLogs' | 'moodLogs' | 'dailyCheckins';
  id: string;
  data: Record<string, unknown>;
  /** Replace the document exactly (used to drop stale linkage). */
  replace?: boolean;
}

/**
 * Plan the one-time (but idempotent — safe to run on every load)
 * reconciliation of pre-existing data:
 * - check-in panic with no linked episode → create/link canonical
 *   episode (never when a delete tombstone is newer than the check-in);
 * - check-in sleep/mood → deterministic sleep/mood docs when the
 *   check-in is the newer source; a newer manual sleep log updates
 *   the check-in's sleepHours instead;
 * - manual sleep/mood duplicates are left in place (canonical
 *   pickers collapse them) — migration never deletes user records.
 * Running it twice produces no writes the second time.
 */
export function planMigration(input: {
  checkins: readonly DailyCheckIn[];
  episodes: readonly EpisodeWithId[];
  sleepLogs: readonly SleepLogWithId[];
  moodLogs: readonly MoodLogWithId[];
  /** date → deletedAt for check-ins deleted on any device. */
  deletedCheckinDates?: Record<string, number>;
  /** episode id → deletedAt; a deleted check-in episode is not recreated. */
  deletedEpisodeIds?: Record<string, number>;
  /** Delete-all generation: pre-wipe check-ins never migrate back. */
  wipedAt?: number;
  now: number;
}): MigrationWrite[] {
  const { now } = input;
  const deleted = input.deletedCheckinDates ?? {};
  const checkins = asList(input.checkins).filter(
    (c) => typeof c.date === 'string' && c.date,
  );
  const episodes = asList(input.episodes);
  const sleepLogs = asList(input.sleepLogs);
  const moodLogs = asList(input.moodLogs);
  const writes: MigrationWrite[] = [];
  const sleepByDate = canonicalSleepByDate(sleepLogs);
  const moodByDate = canonicalMoodByDate(moodLogs);
  // Episodes as they will exist after planned writes, so two
  // check-ins cannot both claim the same manual episode.
  const workingEpisodes: EpisodeWithId[] = [...episodes];

  for (const checkin of [...checkins].sort((a, b) =>
    a.date.localeCompare(b.date),
  )) {
    const tombstone = deleted[checkin.date] ?? 0;
    if (tombstone > (checkin.updatedAt ?? 0)) continue;
    if (
      (input.wipedAt ?? 0) > 0 &&
      (checkin.updatedAt ?? 0) <= (input.wipedAt ?? 0)
    )
      continue;

    const episodeTombstone =
      input.deletedEpisodeIds?.[checkinEpisodeId(checkin.date)] ?? 0;
    const linked = linkedEpisodeForDate(workingEpisodes, checkin.date);
    if (
      checkin.panic?.hadEpisode &&
      linked &&
      !isPanicEpisode(linked) &&
      stampOf(linked) >= (checkin.updatedAt ?? 0)
    ) {
      // Linked episode reclassified to not-panic in the tracker: the
      // stored check-in must stop claiming a panic too (P1-3).
      writes.push({
        collection: 'dailyCheckins',
        id: checkin.date,
        data: {
          panic: {
            hadEpisode: false,
            caffeine: '',
            place: '',
            sensation: '',
            fearedThought: '',
            beliefPeak: null,
            beliefAfter: null,
            avoidance: '',
            whatHelped: '',
            intensity: null,
            minutesToNormal: null,
          },
          updatedAt: stampOf(linked),
        },
      });
    } else if (
      checkin.panic?.hadEpisode &&
      episodeTombstone <= (checkin.updatedAt ?? 0) &&
      !linked
    ) {
      const action = planEpisodeSync(checkin, workingEpisodes, now);
      if (action.kind === 'upsert') {
        writes.push({
          collection: 'episodes',
          id: action.id,
          data: action.episode as unknown as Record<string, unknown>,
        });
        workingEpisodes.push({ ...action.episode, id: action.id });
      }
    }

    const sleep = sleepByDate.get(checkin.date);
    // Untouched-default signature: the blank draft's 7h with no
    // quality was never recorded sleep (save() deliberately does not
    // fabricate a log from it), so migration must not either. A real
    // 7h entry carries a quality or differs from the default; the
    // embedded check-in value still shows in the report either way.
    const sleepIsUntouchedDefault =
      checkin.sleepHours === 7 && !checkin.sleepQuality;
    if (!sleep && !sleepIsUntouchedDefault) {
      writes.push({
        collection: 'sleepLogs',
        id: sleepLogId(checkin.date),
        data: sleepDocFromCheckin(
          checkin,
          checkin.updatedAt || now,
        ) as unknown as Record<string, unknown>,
      });
    } else if (
      sleep &&
      (sleep.hours !== checkin.sleepHours ||
        (checkin.sleepQuality && sleep.quality !== checkin.sleepQuality))
    ) {
      if ((checkin.updatedAt ?? 0) >= stamp(sleep)) {
        // Even when the canonical doc already is sleep_{date}: a
        // failed/dead-lettered sleep op or an old import can leave
        // it stale against a newer check-in (P1-3).
        writes.push({
          collection: 'sleepLogs',
          id: sleepLogId(checkin.date),
          data: sleepDocFromCheckin(
            checkin,
            checkin.updatedAt || now,
            sleep,
          ) as unknown as Record<string, unknown>,
        });
      } else {
        writes.push({
          collection: 'dailyCheckins',
          id: checkin.date,
          data: {
            sleepHours: sleep.hours,
            sleepQuality: sleep.quality,
            updatedAt: stamp(sleep),
          },
        });
      }
    }

    if (asFinite(checkin.mood) !== null) {
      const mood = moodByDate.get(checkin.date);
      if (!mood) {
        const doc = moodDocFromCheckin(checkin, checkin.updatedAt || now);
        if (doc) {
          writes.push({
            collection: 'moodLogs',
            id: moodLogId(checkin.date),
            data: doc as unknown as Record<string, unknown>,
          });
        }
      } else if (
        moodScoreOf(mood) !== checkin.mood &&
        (checkin.updatedAt ?? 0) >= stamp(mood)
      ) {
        const doc = moodDocFromCheckin(checkin, checkin.updatedAt || now, mood);
        if (doc) {
          writes.push({
            collection: 'moodLogs',
            id: moodLogId(checkin.date),
            data: doc as unknown as Record<string, unknown>,
          });
        }
      }
    }
  }
  return writes;
}

export type { EpisodeClassification };
