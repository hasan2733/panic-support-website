/**
 * Daily Check-in (Phase 1): Time Structuring + Egogram + mood/anxiety +
 * panic fields, with Learn/context for first-time users and diagrams.
 * Local-first for guests; Firestore sync (dailyCheckins/{date}) when signed in.
 * Panic/sleep/mood are canonical in episodes/sleepLogs/moodLogs: saving
 * here auto-logs/updates the deterministic linked records (see
 * lib/canonicalData), and tracker episodes show as a derived summary
 * without fabricating a check-in.
 */
import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { useLanguage } from '../i18n/LanguageContext';
import { formatScaleValue } from '../i18n/format';
import { isRomanBanglaActive, romanInline } from '../i18n/romanRuntime';
import {
  EGO_STATES,
  EXAMPLE_DAY,
  GLOSSARY,
  LEARN_INTRO,
  SCALE_LABELS,
  TIME_CATEGORIES,
  adjustTime,
  checkinLearnedKey,
  checkinLoggedAt,
  backfilledCheckinCount,
  checkinSelectableDates,
  egogramItemsForDate,
  isBackfilledCheckin,
  lastSevenCount,
  localDateKey,
  rescaleTime,
  timeTotal,
  wakingHours,
  type DailyCheckIn as CheckIn,
  type Lang,
  type PanicFields,
  type TimeCategoryId,
} from '../lib/checkin';
import {
  clearDeletedCheckinDate,
  enqueuePendingSync,
  processPendingSync,
  readLocalCheckIns,
  readPendingSync,
  rememberWipedAt,
  recordDeletedCheckinDate,
  writeLocalCheckIns,
  type PendingSyncOp,
} from '../lib/checkinStorage';
import {
  blankCheckIn,
  canonicalMoodByDate,
  canonicalSleepByDate,
  derivedDaySummary,
  dropPreWipeCheckins,
  isBlankCheckInDraft,
  linkedEpisodeForDate,
  localTimezone,
  mergeCheckinDraft,
  moodDocFromCheckin,
  moodLogId,
  moodScoreOf,
  panicFieldsForDraft,
  planEpisodeSync,
  planMigration,
  sleepDocFromCheckin,
  sleepLogId,
  type EpisodeWithId,
  type MoodLogWithId,
  type SleepLogWithId,
} from '../lib/canonicalData';
import { CheckInTable, EgogramChart, TimeStackedBars } from './CheckInCharts';
// Report + chart code loads only when the report tab is opened (#285):
// check-in itself stays light for everyone who never opens a report.
const ReportView = lazy(() =>
  import('../report/ReportView').then((m) => ({ default: m.ReportView })),
);
import { toReportCheckins } from '../report/adapter';
import { downloadAllCsv } from '../report/csv';
import { buildAllData, hasAnyData } from '../report/allData';
import { loadLearningProgress } from '../lib/learningProgress';
import {
  readEmergencyContactsState,
  subscribeEmergencyContacts,
} from '../lib/emergencyContacts';
import {
  readDramaReflections,
  subscribeDramaReflections,
} from '../lib/dramaReflectionStore';
import {
  GAME_SESSIONS_EVENT,
  loadGuestGameSessions,
} from '../lib/gameSessions';
import type {
  ChatMessage,
  ExposureStep,
  FaithNote,
  PracticeSession,
  Reflection,
  ThoughtRecord,
} from '../types';
import type { ReportPeriod } from '../report/types';
import {
  Card,
  CrisisTextBanner,
  PageHeader,
  PrimaryButton,
  Screen,
  SectionTitle,
  confirmDialog,
} from './ui';
import { gentleHaptic } from '../lib/comfortPrefs';

const L = (lang: Lang, en: string, bn: string) =>
  isRomanBanglaActive() ? romanInline(en, bn) : lang === 'bn' ? bn : en;

const emptyPanic = (): PanicFields => ({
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
});


/**
 * One egogram question's rating options as a radiogroup with roving
 * tabindex (#267): one Tab stop per question, arrow keys (and Home/End)
 * move focus only, Enter/Space (native button activation) confirms.
 * This mirrors MoodScale so both radiogroups behave the same way.
 * "Didn't come up today" is the last radio (value null); an unanswered
 * question is undefined and stays unanswered until a confirm.
 */
function EgogramRating({
  lang,
  label,
  describedBy,
  value,
  optionLabels,
  onSelect,
}: {
  lang: Lang;
  label: string;
  describedBy?: string;
  value: number | null | undefined;
  optionLabels: string[];
  onSelect: (value: number | null) => void;
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const options: Array<number | null> = [
    ...SCALE_LABELS.map((_, i) => i),
    null,
  ];
  const checkedIndex = value === undefined ? -1 : options.indexOf(value);
  const tabStop = focused ?? (checkedIndex >= 0 ? checkedIndex : 0);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown')
      next = (index + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      next = (index - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next === null) return;
    e.preventDefault();
    setFocused(next);
    buttons.current[next]?.focus();
  };

  return (
    <div
      className="mt-2 flex flex-wrap gap-1.5"
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
    >
      {options.map((option, i) => {
        const selected = value !== undefined && value === option;
        return (
          <button
            key={option === null ? 'did-not-come-up' : SCALE_LABELS[option].en}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={optionLabels[i]}
            tabIndex={i === tabStop ? 0 : -1}
            onFocus={() => setFocused(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => {
              setFocused(i);
              onSelect(option);
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              selected
                ? 'bg-glow-500/30 text-mist-100'
                : option === null
                  ? 'bg-night-800 text-mist-600'
                  : 'bg-night-800 text-mist-500'
            }`}
          >
            {option === null
              ? L(lang, "Didn't come up today", 'আজ এই পরিস্থিতি আসেনি')
              : `${option} · ${L(lang, SCALE_LABELS[option].en, SCALE_LABELS[option].bn)}`}
          </button>
        );
      })}
    </div>
  );
}

type Tab = 'checkin' | 'charts' | 'learn' | 'report';

export default function DailyCheckIn() {
  const { user } = useAuth();
  // Remount per account (or guest) so a draft, saved message or loaded list never carries over.
  return <DailyCheckInScope key={user?.uid ?? 'guest'} />;
}

function DailyCheckInScope() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const lang: Lang = language === 'bn' ? 'bn' : 'en';
  const uid = user?.uid ?? null;
  const {
    items: cloudItems,
    loading: cloudLoading,
    error: cloudError,
    hasPendingWrites: cloudPendingWrites,
  } = useCollection<CheckIn>(uid, 'dailyCheckins');
  // All existing user data for the report (account-scoped via uid
  // collections; uid is null for guests, so nothing subscribes then).
  const {
    items: thoughtRecords,
    loading: thoughtLoading,
    error: thoughtError,
  } = useCollection<ThoughtRecord>(uid, 'thoughtRecords');
  const {
    items: trackerEpisodes,
    loading: episodesLoading,
    error: episodesError,
  } = useCollection<EpisodeWithId>(uid, 'episodes');
  const {
    items: sleepLogs,
    loading: sleepLoading,
    error: sleepError,
  } = useCollection<SleepLogWithId>(uid, 'sleepLogs');
  const {
    items: moodLogs,
    loading: moodLoading,
    error: moodError,
  } = useCollection<MoodLogWithId>(uid, 'moodLogs');
  const {
    items: faithNotes,
    loading: faithLoading,
    error: faithError,
  } = useCollection<FaithNote>(uid, 'faithNotes');
  const {
    items: reflections,
    loading: reflectionsLoading,
    error: reflectionsError,
  } = useCollection<Reflection>(uid, 'reflections');
  const {
    items: practiceSessions,
    loading: practiceLoading,
    error: practiceError,
  } = useCollection<PracticeSession>(uid, 'practiceSessions');
  const {
    items: exposureSteps,
    loading: exposureLoading,
    error: exposureError,
  } = useCollection<ExposureStep>(uid, 'exposureSteps');
  // Chat enters the report as counts only (buildAllData reads just
  // role + createdAt; message content never reaches the report).
  const {
    items: chatMessages,
    loading: chatLoading,
    error: chatError,
  } = useCollection<ChatMessage>(uid, 'chatMessages');
  const [dramaTick, setDramaTick] = useState(0);
  const [gameTick, setGameTick] = useState(0);
  useEffect(() => {
    const bump = () => setGameTick((n) => n + 1);
    window.addEventListener(GAME_SESSIONS_EVENT, bump);
    return () => window.removeEventListener(GAME_SESSIONS_EVENT, bump);
  }, []);
  const [emergencyTick, setEmergencyTick] = useState(0);
  // Local check-ins are encrypted at rest, so loading is async. Until it
  // finishes, save/delete re-read the stored entries first so a fast save
  // can never overwrite entries that have not loaded yet.
  const [localItems, setLocalItems] = useState<CheckIn[]>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const [tab, setTab] = useState<Tab>(() =>
    localStorage.getItem(checkinLearnedKey(uid)) ? 'checkin' : 'learn',
  );
  const draftDirty = useRef(false);
  // The saved version the current draft was derived from (stale-draft
  // merge base), whether sleep was explicitly edited, and dirty
  // drafts stashed per date so switching days never discards edits.
  const draftBase = useRef<CheckIn>(blankCheckIn(today));
  const sleepTouched = useRef(false);
  const stashedDrafts = useRef(
    new Map<string, { draft: CheckIn; base: CheckIn; sleepTouched: boolean }>(),
  );
  const loadedSignature = useRef('');
  const migrationDone = useRef(false);
  const mountTime = useRef(Date.now());
  const retryTimer = useRef<number | undefined>(undefined);
  const [deletedDates, setDeletedDates] = useState<Record<string, number>>({});
  const [deletedEpisodeIds, setDeletedEpisodeIds] = useState<
    Record<string, number>
  >({});
  const [deletedLoaded, setDeletedLoaded] = useState(false);
  // Delete-all generation guard: a wipe on another device must not be
  // undone by this device's stale local check-ins (see canonicalData).
  const [wipedAt, setWipedAt] = useState(0);
  // Bumped on save/delete so a slow initial load cannot overwrite newer
  // entries (or the saved message) when it finally resolves.
  const localVersion = useRef(0);
  // Account switch / sign-out: reload only this scope's local data.
  useEffect(() => {
    let cancelled = false;
    const versionAtLoad = localVersion.current;
    setLocalLoaded(false);
    setTab(localStorage.getItem(checkinLearnedKey(uid)) ? 'checkin' : 'learn');
    readLocalCheckIns(uid).then((entries) => {
      if (cancelled || localVersion.current !== versionAtLoad) return;
      setLocalItems(entries);
      setLocalLoaded(true);
    });
    void (async () => {
      const pending = await readPendingSync(uid);
      const dates = { ...pending.deletedCheckinDates };
      if (uid) {
        try {
          const { getUserDoc } = await import('../lib/db');
          const remote = await getUserDoc<{ dates?: Record<string, number> }>(
            uid,
            'settings',
            'deletedCheckins',
          );
          if (remote?.dates) {
            for (const [d, at] of Object.entries(remote.dates)) {
              dates[d] = Math.max(dates[d] ?? 0, at);
            }
          }
          const remoteEpisodes = await getUserDoc<{
            ids?: Record<string, number>;
          }>(uid, 'settings', 'deletedEpisodes');
          if (remoteEpisodes?.ids && !cancelled) {
            setDeletedEpisodeIds(remoteEpisodes.ids);
          }
          const tombstones = await getUserDoc<{ wipedAt?: number }>(
            uid,
            'settings',
            'dataTombstones',
          );
          if (typeof tombstones?.wipedAt === 'number' && !cancelled) {
            setWipedAt(tombstones.wipedAt);
            rememberWipedAt(uid, tombstones.wipedAt);
          }
        } catch {
          /* local tombstones still apply */
        }
      }
      if (!cancelled) {
        setDeletedDates(dates);
        setDeletedLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid]);
  const [draft, setDraft] = useState<CheckIn>(() => blankCheckIn(today));
  const [savedMsg, setSavedMsg] = useState('');
  const [showHelp, setShowHelp] = useState<string | null>(null);
  const egogramHelpIdPrefix = useId().replace(/:/g, '');
  const [period, setPeriod] = useState<ReportPeriod>('week');
  useEffect(() => {
    setDramaTick((x) => x + 1);
  }, [uid, tab]);
  // Emergency contacts decrypt async into their cache; recompute the
  // report data when the real contacts land (or change elsewhere).
  useEffect(
    () => subscribeEmergencyContacts(() => setEmergencyTick((x) => x + 1)),
    [],
  );
  // Drama reflections are encrypted at rest (#377) and decrypt async
  // into their cache; recompute the report when the real log lands.
  useEffect(
    () => subscribeDramaReflections(() => setDramaTick((x) => x + 1)),
    [],
  );

  const checkins = useMemo(() => {
    const byDate = new Map<string, CheckIn>();
    dropPreWipeCheckins(
      localItems,
      new Set(cloudItems.map((c) => c.date)),
      wipedAt,
    ).forEach((c) => byDate.set(c.date, c));
    cloudItems.forEach((c) => {
      const cur = byDate.get(c.date);
      if (!cur || (c.updatedAt ?? 0) >= (cur.updatedAt ?? 0))
        byDate.set(c.date, c);
    });
    // A deleted day stays deleted even if a stale cloud/local copy
    // is still around while the delete retries.
    return [...byDate.values()]
      .filter((c) => (deletedDates[c.date] ?? 0) <= (c.updatedAt ?? 0))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [localItems, cloudItems, deletedDates, wipedAt]);

  const sleepByDate = useMemo(
    () => canonicalSleepByDate(sleepLogs),
    [sleepLogs],
  );
  const moodByDate = useMemo(() => canonicalMoodByDate(moodLogs), [moodLogs]);
  const daySummary = derivedDaySummary(
    trackerEpisodes,
    date,
    checkins.find((c) => c.date === date),
  );

  const extraData = useMemo(
    () =>
      buildAllData({
        thoughtRecords,
        episodes: trackerEpisodes,
        sleepLogs,
        moodLogs,
        faithNotes,
        reflections,
        practiceSessions,
        exposureSteps,
        chatMessages,
        drama: readDramaReflections(uid).entries,
        // Guest game history only; signed-in rounds derive from
        // practiceSessions kind 'game' inside buildAllData (#345).
        calmGames: uid ? undefined : loadGuestGameSessions(),
        learningProgress: loadLearningProgress(),
        emergencyContacts: readEmergencyContactsState(),
      }),
    [
      thoughtRecords,
      trackerEpisodes,
      sleepLogs,
      moodLogs,
      faithNotes,
      reflections,
      practiceSessions,
      exposureSteps,
      chatMessages,
      uid,
      dramaTick,
      gameTick,
      emergencyTick,
    ],
  );
  const hasReportData = checkins.length > 0 || hasAnyData(extraData);
  // Report state: never render/print/export a partial report while
  // collections or local check-ins are still loading, or after a
  // collection error; guests get the guest note/empty state.
  const reportLoading =
    !localLoaded ||
    cloudLoading ||
    thoughtLoading ||
    episodesLoading ||
    sleepLoading ||
    moodLoading ||
    faithLoading ||
    reflectionsLoading ||
    practiceLoading ||
    exposureLoading ||
    chatLoading;
  const reportError =
    cloudError ||
    thoughtError ||
    episodesError ||
    sleepError ||
    moodError ||
    faithError ||
    reflectionsError ||
    practiceError ||
    exposureError ||
    chatError;
  const reportStatus = reportError
    ? 'error'
    : reportLoading
      ? 'loading'
      : !user
        ? 'guest'
        : 'ready';

  // Build the draft for a date from the saved check-in, overlaid with
  // canonical episode/sleep/mood data when those are newer (tracker
  // edit, sleep card, dashboard mood). Never fabricates a check-in:
  // a tracker-only panic only pre-fills the editable panic fields.
  const buildDraft = (forDate: string): { draft: CheckIn; base: CheckIn } => {
    const existing = checkins.find((c) => c.date === forDate);
    const base: CheckIn = existing
      ? { ...existing, panic: { ...emptyPanic(), ...existing.panic } }
      : blankCheckIn(forDate);
    const next: CheckIn = { ...base, panic: { ...base.panic } };
    const panic = panicFieldsForDraft(existing, trackerEpisodes, forDate);
    if (panic) next.panic = { ...emptyPanic(), ...panic };
    const sleep = sleepByDate.get(forDate);
    if (
      sleep &&
      (!existing ||
        (sleep.updatedAt ?? sleep.createdAt) > (existing.updatedAt ?? 0))
    ) {
      next.sleepHours = sleep.hours;
      next.sleepQuality = sleep.quality;
    } else if (existing?.sleepQuality) {
      next.sleepQuality = existing.sleepQuality;
    } else if (sleep) {
      next.sleepQuality = sleep.quality;
    }
    const mood = moodByDate.get(forDate);
    if (
      mood &&
      (!existing ||
        (mood.updatedAt ?? mood.createdAt) > (existing.updatedAt ?? 0))
    ) {
      next.mood = moodScoreOf(mood);
    }
    return { draft: next, base };
  };

  // Identity of the canonical inputs buildDraft(date) overlays, so
  // the load effect below (and clearDraft) can tell whether the
  // current clean draft already reflects them.
  const loadedSignatureFor = (forDate: string): string => {
    const existing = checkins.find((c) => c.date === forDate);
    const linked = linkedEpisodeForDate(trackerEpisodes, forDate);
    return [
      forDate,
      existing?.updatedAt ?? 0,
      linked ? (linked.updatedAt ?? linked.createdAt) : 0,
      sleepByDate.get(forDate)?.updatedAt ??
        sleepByDate.get(forDate)?.createdAt ??
        0,
      moodByDate.get(forDate)?.updatedAt ??
        moodByDate.get(forDate)?.createdAt ??
        0,
      localLoaded,
    ].join(':');
  };

  // Cloud/local data arriving late refreshes a clean draft (never a
  // dirty one, and never blank-overwrites a saved entry).
  useEffect(() => {
    if (draftDirty.current) return;
    const signature = loadedSignatureFor(date);
    if (signature === loadedSignature.current) return;
    loadedSignature.current = signature;
    const { draft: next, base } = buildDraft(date);
    draftBase.current = base;
    sleepTouched.current = false;
    setDraft(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkins, trackerEpisodes, sleepByDate, moodByDate, date, localLoaded]);

  const switchDate = (nextDate: string) => {
    if (nextDate === date) return;
    if (draftDirty.current) {
      stashedDrafts.current.set(date, {
        draft,
        base: draftBase.current,
        sleepTouched: sleepTouched.current,
      });
    }
    setSavedMsg('');
    const stashed = stashedDrafts.current.get(nextDate);
    setDate(nextDate);
    if (stashed) {
      // Dirty draft for that day is restored exactly as left.
      draftDirty.current = true;
      draftBase.current = stashed.base;
      sleepTouched.current = stashed.sleepTouched;
      loadedSignature.current = '';
      setDraft(stashed.draft);
    } else {
      draftDirty.current = false;
      loadedSignature.current = '';
    }
  };

  // Retry queued cloud writes (mount + reconnect + backoff timer),
  // then run the idempotent migration once initial data has loaded.
  const runSync = async (): Promise<number> => {
    if (!uid) return 0;
    const remaining = await processPendingSync(uid, async (op) => {
      const db = await import('../lib/db');
      if (op.kind === 'delete')
        await db.deleteItem(uid, op.collection, op.docId);
      else if (
        op.kind === 'replace' &&
        typeof db.replaceUserDoc === 'function'
      ) {
        await db.replaceUserDoc(uid, op.collection, op.docId, op.data ?? {});
      } else await db.setUserDoc(uid, op.collection, op.docId, op.data ?? {});
    });
    if (remaining > 0) {
      window.clearTimeout(retryTimer.current);
      retryTimer.current = window.setTimeout(() => {
        void runSync();
      }, 15000);
    }
    // Permanently rejected queued writes are moved aside (dead
    // letter) so they cannot block sync forever — say so honestly
    // instead of implying everything synced.
    const dead = (await readPendingSync(uid)).deadLetter?.length ?? 0;
    if (dead > 0) {
      setSavedMsg(
        L(
          lang,
          `${dead} queued change${dead === 1 ? '' : 's'} could not sync and ${dead === 1 ? 'was' : 'were'} set aside so other changes can sync. Your entries on this device are unchanged.`,
          `${dead}টি অপেক্ষমাণ পরিবর্তন সিঙ্ক করা যায়নি, তাই বাকিগুলো সিঙ্ক হতে সেগুলো আলাদা রাখা হয়েছে। এই ডিভাইসের এন্ট্রি অপরিবর্তিত আছে।`,
        ),
      );
    }
    return remaining;
  };

  useEffect(() => {
    if (!uid) return;
    void runSync();
    const onOnline = () => {
      void runSync();
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearTimeout(retryTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  useEffect(() => {
    if (!uid || migrationDone.current) return;
    if (
      !localLoaded ||
      !deletedLoaded ||
      cloudLoading ||
      episodesLoading ||
      sleepLoading ||
      moodLoading
    )
      return;
    migrationDone.current = true;
    const writes = planMigration({
      // Only pre-existing check-ins: ones saved this session already
      // synced their linked episode/sleep/mood in save().
      checkins: checkins.filter((c) => (c.updatedAt ?? 0) <= mountTime.current),
      episodes: trackerEpisodes,
      sleepLogs,
      moodLogs,
      deletedCheckinDates: deletedDates,
      deletedEpisodeIds,
      wipedAt,
      now: Date.now(),
    });
    if (writes.length === 0) return;
    void (async () => {
      const failed: Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts'>[] = [];
      for (const w of writes) {
        try {
          const db = await import('../lib/db');
          // Canonical docs replace exactly so stale linkage/fields
          // cannot survive a merge; dailyCheckins writes are partial.
          if (w.collection === 'dailyCheckins') {
            await db.setUserDoc(uid, w.collection, w.id, w.data);
          } else {
            await db.replaceUserDoc(uid, w.collection, w.id, w.data);
          }
        } catch {
          failed.push({
            collection: w.collection,
            docId: w.id,
            kind: w.collection === 'dailyCheckins' ? 'upsert' : 'replace',
            data: w.data,
          });
        }
      }
      if (failed.length) {
        await enqueuePendingSync(uid, failed);
        void runSync();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    uid,
    localLoaded,
    deletedLoaded,
    cloudLoading,
    episodesLoading,
    sleepLoading,
    moodLoading,
    wipedAt,
  ]);

  const items = egogramItemsForDate(date);
  const waking = wakingHours(draft.sleepHours);
  const allocated = timeTotal(draft.time);
  const remaining = Math.round((waking - allocated) * 2) / 2;
  // #278: calm step progress across the three numbered parts.
  // A part counts when it has any real answer — never pressure to
  // finish, and unanswered parts stay honestly uncounted.
  const checkinPartsDone = [
    allocated > 0,
    items.some((item) => draft.egogram[item.id] !== undefined),
    draft.mood !== null || draft.anxietyAvg !== null,
  ].filter(Boolean).length;
  const weekCount = lastSevenCount(checkins, today);

  const patch = (p: Partial<CheckIn>) => {
    draftDirty.current = true;
    if ('sleepHours' in p || 'sleepQuality' in p) sleepTouched.current = true;
    setDraft((d) => ({ ...d, ...p }));
  };

  type SyncOp = Omit<PendingSyncOp, 'id' | 'queuedAt' | 'attempts'>;

  /** Execute cloud ops in order; queue whatever fails for retry. */
  async function executeOps(ops: SyncOp[]): Promise<boolean> {
    if (!uid || ops.length === 0) return true;
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i];
      try {
        const db = await import('../lib/db');
        if (op.kind === 'delete')
          await db.deleteItem(uid, op.collection, op.docId);
        else if (
          op.kind === 'replace' &&
          typeof db.replaceUserDoc === 'function'
        ) {
          await db.replaceUserDoc(uid, op.collection, op.docId, op.data ?? {});
        } else await db.setUserDoc(uid, op.collection, op.docId, op.data ?? {});
      } catch {
        await enqueuePendingSync(uid, ops.slice(i));
        window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => {
          void runSync();
        }, 15000);
        return false;
      }
    }
    return true;
  }

  /** Episode ops for a plan, including hidden-duplicate cleanup. */
  function episodeOps(action: ReturnType<typeof planEpisodeSync>): SyncOp[] {
    const ops: SyncOp[] = [];
    if (action.kind === 'upsert' || action.kind === 'unlink') {
      ops.push({
        collection: 'episodes',
        docId: action.id,
        kind: 'replace',
        data: action.episode as unknown as Record<string, unknown>,
      });
      for (const id of action.alsoDelete ?? []) {
        ops.push({ collection: 'episodes', docId: id, kind: 'delete' });
      }
    } else if (action.kind === 'delete') {
      ops.push({ collection: 'episodes', docId: action.id, kind: 'delete' });
    }
    if (action.kind === 'delete' || action.kind === 'unlink') {
      for (const id of action.alsoDelete ?? []) {
        ops.push({ collection: 'episodes', docId: id, kind: 'delete' });
      }
      for (const extra of action.alsoUnlink ?? []) {
        ops.push({
          collection: 'episodes',
          docId: extra.id,
          kind: 'replace',
          data: extra.episode as unknown as Record<string, unknown>,
        });
      }
    }
    return ops;
  }

  // Saving/deleting before the canonical collections load plans
  // episode/sleep/mood sync against an empty snapshot: a fast save
  // creates checkin_{date} beside an existing manual episode, a fast
  // delete orphans linked docs. Ask for a moment instead.
  const canonicalLoading =
    uid !== null && (episodesLoading || sleepLoading || moodLoading);
  // Planning against a failed (empty) canonical snapshot creates
  // duplicates/orphans just like planning while loading (P1-9).
  const canonicalError =
    uid !== null && Boolean(episodesError || sleepError || moodError);

  async function save() {
    if (canonicalLoading || canonicalError) {
      setSavedMsg(
        L(
          lang,
          'Your saved days could not be loaded fully yet — please check your connection and try saving again in a moment, so nothing is duplicated.',
          'আপনার সংরক্ষিত দিনগুলো এখনো লোড হচ্ছে — একটু পরে আবার সংরক্ষণ করুন।',
        ),
      );
      return;
    }
    const now = Date.now();
    const wasSleepTouched = sleepTouched.current;
    const followUps = { ...draft.followUps };
    if (draft.time.games < 2) delete followUps.games;
    if (draft.time.withdrawal < 2) delete followUps.withdrawal;
    if (draft.time.intimacy !== 0) delete followUps.intimacy;
    const { id: _draftId, ...draftFields } = draft as CheckIn & { id?: string };
    const existingForProvenance = checkins.find((c) => c.date === draft.date);
    let entry: CheckIn = {
      ...draftFields,
      followUps,
      panic: draft.panic.hadEpisode ? draft.panic : emptyPanic(),
      timezone: localTimezone(),
      createdAt: draft.createdAt || now,
      // Honest backfill (#500): first-logged time is preserved on
      // edits (legacy entries derive it from createdAt); a new
      // entry for a past day is stamped with the real logging time,
      // never backdated to the day it describes.
      loggedAt: existingForProvenance
        ? (checkinLoggedAt(existingForProvenance) ?? now)
        : now,
      updatedAt: now,
    };
    // Stale draft vs newer saved version: merge the user's changed
    // fields onto the newer version instead of overwriting it.
    const existing = checkins.find((c) => c.date === entry.date);
    if (
      existing &&
      (existing.updatedAt ?? 0) > (draftBase.current.updatedAt ?? 0) &&
      draftBase.current.date === entry.date
    ) {
      entry = {
        ...mergeCheckinDraft(draftBase.current, entry, existing),
        updatedAt: now,
      };
    }
    const base = localLoaded ? localItems : await readLocalCheckIns(uid);
    const nextLocal = [
      ...base.filter((c) => c.date !== entry.date),
      entry,
    ].sort((a, b) => a.date.localeCompare(b.date));
    localVersion.current += 1;
    setLocalItems(nextLocal);
    setLocalLoaded(true);
    draftDirty.current = false;
    draftBase.current = entry;
    stashedDrafts.current.delete(entry.date);
    const wasDeleted = (deletedDates[entry.date] ?? 0) > 0;
    if (wasDeleted) {
      setDeletedDates((d) => {
        const next = { ...d };
        delete next[entry.date];
        return next;
      });
      await clearDeletedCheckinDate(uid, entry.date);
    }
    // Encrypted at rest; if secure storage is unavailable the entry stays
    // in memory and the cloud save below may still work.
    await writeLocalCheckIns(uid, nextLocal);
    gentleHaptic('save'); // #197, only if enabled in Settings
    if (uid) {
      const ops: SyncOp[] = [
        {
          // Replace, not merge: removed follow-ups/panic fields must
          // not linger in the cloud copy.
          collection: 'dailyCheckins',
          docId: entry.date,
          kind: 'replace',
          data: entry as unknown as Record<string, unknown>,
        },
      ];
      // Canonical episode: create/update/link, or remove/unlink when
      // panic was taken out of the check-in.
      ops.push(...episodeOps(planEpisodeSync(entry, trackerEpisodes, now)));
      // Canonical sleep: sync when edited, or when a saved check-in
      // and the sleep log disagree. An untouched blank-draft default
      // (7h) is never fabricated into a sleep log.
      const canonicalSleep = sleepByDate.get(entry.date);
      // Same untouched-default guard as migration: re-saving an
      // existing check-in whose sleep was never recorded (7h, no
      // quality) must not fabricate a sleep log either.
      const sleepRecorded =
        wasSleepTouched ||
        entry.sleepHours !== 7 ||
        Boolean(entry.sleepQuality);
      if (
        sleepRecorded &&
        (wasSleepTouched ||
          (existing &&
            (!canonicalSleep ||
              canonicalSleep.hours !== entry.sleepHours ||
              (entry.sleepQuality &&
                canonicalSleep.quality !== entry.sleepQuality))))
      ) {
        ops.push({
          collection: 'sleepLogs',
          docId: sleepLogId(entry.date),
          kind: 'replace',
          data: sleepDocFromCheckin(
            entry,
            now,
            canonicalSleep,
          ) as unknown as Record<string, unknown>,
        });
      }
      // Canonical mood: corrections update mood_{date}, never append.
      // Clearing mood deletes the canonical doc(s) so the cleared
      // mood cannot resurrect on next open (P1-2).
      const canonicalMood = moodByDate.get(entry.date);
      if (entry.mood === null) {
        const moodIds = new Set<string>();
        if (canonicalMood?.id) moodIds.add(canonicalMood.id);
        if (moodLogs.some((l) => l.id === moodLogId(entry.date))) {
          moodIds.add(moodLogId(entry.date));
        }
        // Only clear when this check-in previously carried a mood or
        // the canonical doc is check-in-derived: an untouched blank
        // draft must not delete a dashboard mood for the day.
        const hadMood =
          (existing?.mood ?? null) !== null ||
          canonicalMood?.source === 'checkin' ||
          canonicalMood?.id === moodLogId(entry.date);
        if (hadMood) {
          for (const id of moodIds) {
            ops.push({ collection: 'moodLogs', docId: id, kind: 'delete' });
          }
        }
      } else if (!canonicalMood || moodScoreOf(canonicalMood) !== entry.mood) {
        const doc = moodDocFromCheckin(entry, now, canonicalMood);
        if (doc) {
          ops.push({
            collection: 'moodLogs',
            docId: moodLogId(entry.date),
            kind: 'replace',
            data: doc as unknown as Record<string, unknown>,
          });
        }
      }
      if (wasDeleted) {
        const dates = { ...deletedDates };
        delete dates[entry.date];
        ops.push({
          collection: 'settings',
          docId: 'deletedCheckins',
          kind: 'replace',
          data: { dates, updatedAt: now },
        });
      }
      const episodeTombstoneId = `checkin_${entry.date}`;
      if (entry.panic.hadEpisode && deletedEpisodeIds[episodeTombstoneId]) {
        const ids = { ...deletedEpisodeIds };
        delete ids[episodeTombstoneId];
        setDeletedEpisodeIds(ids);
        ops.push({
          collection: 'settings',
          docId: 'deletedEpisodes',
          kind: 'replace',
          data: { ids, updatedAt: now },
        });
      }
      sleepTouched.current = false;
      const ok = await executeOps(ops);
      if (!ok) {
        setSavedMsg(
          L(
            lang,
            'Saved on this device. Cloud sync will retry automatically.',
            'এই ডিভাইসে সংরক্ষিত হয়েছে। ক্লাউড সিঙ্ক নিজে থেকেই আবার চেষ্টা হবে।',
          ),
        );
        return;
      }
    }
    setSavedMsg(
      L(
        lang,
        'Saved. Thank you for noticing your day — that itself helps.',
        'সংরক্ষিত হয়েছে। দিনটা লক্ষ্য করার জন্য ধন্যবাদ — এটাই সাহায্য করে।',
      ),
    );
  }

  /**
   * Clear only the unsaved draft (#317): revert to the saved entry
   * for this day if there is one, otherwise to a blank draft. This
   * never deletes the saved record — that is "Delete this day".
   * A non-empty unsaved draft asks first; an empty/default-only
   * draft (or a clean draft with nothing unsaved) clears at once.
   * The revert goes through buildDraft(date) — not the raw saved /
   * blank entry — so canonical overlays newer than the saved entry
   * (dashboard mood, sleep hours/quality, linked-episode panic)
   * survive the clear, with the raw saved/blank entry kept as the
   * merge base. Resetting loadedSignature alone would not do this:
   * no effect dependency changes on clear, so nothing would rebuild.
   */
  async function clearDraft() {
    const hasUnsavedContent =
      draftDirty.current &&
      !isBlankCheckInDraft(draft, { sleepTouched: sleepTouched.current });
    if (
      hasUnsavedContent &&
      !(await confirmDialog(
        L(
          lang,
          'Clear this unsaved check-in draft? Your unsaved changes will be lost. Any saved entry for this day stays.',
          'এই অসংরক্ষিত চেক-ইন খসড়াটি মুছে ফেলবেন? অসংরক্ষিত পরিবর্তনগুলো হারিয়ে যাবে। এই দিনের সংরক্ষিত এন্ট্রি থাকলে তা থেকে যাবে।',
        ),
        L(lang, 'Clear draft', 'খসড়া মুছুন'),
      ))
    ) {
      return;
    }
    const { draft: reverted, base } = buildDraft(date);
    draftDirty.current = false;
    sleepTouched.current = false;
    stashedDrafts.current.delete(date);
    draftBase.current = base;
    // The reverted draft already reflects the current canonical
    // inputs; record that so the load effect does not rebuild it,
    // while a later newer mood/sleep/episode still refreshes it.
    loadedSignature.current = loadedSignatureFor(date);
    setDraft(reverted);
    setSavedMsg('');
  }

  async function deleteEntry() {
    if (canonicalLoading || canonicalError) {
      setSavedMsg(
        L(
          lang,
          'Your saved days could not be loaded fully yet — please check your connection and try deleting again in a moment.',
          'আপনার সংরক্ষিত দিনগুলো এখনো লোড হচ্ছে — একটু পরে আবার মুছুন।',
        ),
      );
      return;
    }
    // Deleting a saved day is destructive and easy to tap by
    // accident, so it always asks first (#317) — even when the
    // saved entry itself is mostly blank. Cancel keeps everything.
    if (
      !(await confirmDialog(
        L(
          lang,
          'Delete the saved check-in for this day? This cannot be undone.',
          'এই দিনের সংরক্ষিত চেক-ইনটি মুছে ফেলবেন? এটি ফেরানো যাবে না।',
        ),
        L(lang, 'Delete', 'মুছে ফেলুন'),
      ))
    ) {
      return;
    }
    const now = Date.now();
    const base = localLoaded ? localItems : await readLocalCheckIns(uid);
    const nextLocal = base.filter((c) => c.date !== date);
    localVersion.current += 1;
    setLocalItems(nextLocal);
    setLocalLoaded(true);
    draftDirty.current = false;
    sleepTouched.current = false;
    stashedDrafts.current.delete(date);
    // Tombstone first: the day cannot resurrect from a stale cloud
    // copy while the cloud delete is still retrying.
    await recordDeletedCheckinDate(uid, date, now);
    const nextDeleted = { ...deletedDates, [date]: now };
    setDeletedDates(nextDeleted);
    await writeLocalCheckIns(uid, nextLocal);
    gentleHaptic('save'); // #197, only if enabled in Settings
    let ok = true;
    if (uid) {
      const ops: SyncOp[] = [
        { collection: 'dailyCheckins', docId: date, kind: 'delete' },
        {
          collection: 'settings',
          docId: 'deletedCheckins',
          kind: 'replace',
          data: { dates: nextDeleted, updatedAt: now },
        },
      ];
      // Removing the check-in removes/unlinks its canonical episode
      // and its check-in-derived sleep/mood docs. Manual tracker /
      // sleep-card / dashboard records for the day are separate
      // records and stay.
      const ghost: CheckIn = { ...blankCheckIn(date), panic: emptyPanic() };
      ops.push(...episodeOps(planEpisodeSync(ghost, trackerEpisodes, now)));
      // Delete the check-in-derived sleep/mood docs even when a newer
      // manual doc is the canonical pick — otherwise the hidden
      // deterministic copy resurfaces as the day's record. Manual
      // records for the day are separate and stay.
      if (
        sleepLogs.some(
          (l) => l.id === sleepLogId(date) && l.source !== 'sleep-log',
        )
      ) {
        ops.push({
          collection: 'sleepLogs',
          docId: sleepLogId(date),
          kind: 'delete',
        });
      }
      if (
        moodLogs.some(
          (l) => l.id === moodLogId(date) && l.source !== 'dashboard',
        )
      ) {
        ops.push({
          collection: 'moodLogs',
          docId: moodLogId(date),
          kind: 'delete',
        });
      }
      ok = await executeOps(ops);
    }
    draftBase.current = blankCheckIn(date);
    loadedSignature.current = '';
    setDraft(blankCheckIn(date));
    setSavedMsg(
      ok
        ? L(lang, 'This day was deleted.', 'এই দিনটি মুছে ফেলা হয়েছে।')
        : L(
            lang,
            'Deleted on this device. Cloud delete will retry automatically.',
            'এই ডিভাইসে মুছে ফেলা হয়েছে। ক্লাউড থেকে মোছা নিজে থেকেই আবার চেষ্টা হবে।',
          ),
    );
  }

  const followUpFor = (id: TimeCategoryId) => {
    if (id === 'games' && draft.time.games >= 2)
      return {
        q: L(
          lang,
          'When were the loops strongest?',
          'চক্রটা কখন সবচেয়ে শক্ত ছিল?',
        ),
        opts: [
          L(lang, 'Morning', 'সকালে'),
          L(lang, 'Class/work', 'ক্লাস/কাজে'),
          L(lang, 'Night', 'রাতে'),
          L(lang, "After someone's words", 'কারো কথার পর'),
        ],
      };
    if (id === 'withdrawal' && draft.time.withdrawal >= 2)
      return {
        q: L(
          lang,
          'Was that recharge, or avoidance?',
          'সেটা শক্তি ফেরানো ছিল, নাকি এড়ানো?',
        ),
        opts: [
          L(lang, 'Recharge', 'শক্তি ফেরানো'),
          L(lang, 'Avoidance', 'এড়ানো'),
          L(lang, 'Mixed', 'মিশ্র'),
        ],
      };
    if (id === 'intimacy' && draft.time.intimacy === 0)
      return {
        q: L(
          lang,
          'Did you talk openly with anyone today?',
          'আজ কারো সঙ্গে খোলামেলা কথা হয়েছে?',
        ),
        opts: [
          L(lang, 'Yes', 'হ্যাঁ'),
          L(lang, 'No', 'না'),
          L(lang, "Didn't feel like it", 'ইচ্ছে করেনি'),
        ],
      };
    return null;
  };

  const sliderRow = (
    label: string,
    value: number | null,
    set: (v: number) => void,
    help?: string,
  ) => (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-medium text-mist-300">{label}</label>
        <span className="text-sm font-bold text-glow-300">
          {value ?? '—'}/10
        </span>
      </div>
      {help && <p className="text-xs text-mist-500">{help}</p>}
      <input
        type="range"
        min={0}
        max={10}
        step={1}
        value={value ?? 0}
        onChange={(e) => set(Number(e.target.value))}
        className="w-full accent-teal-400"
        aria-label={label}
        aria-valuetext={formatScaleValue(value ?? 0, 10, language)}
      />
    </div>
  );

  return (
    <Screen>
      <PageHeader
        kicker={L(lang, 'Daily check-in · 2 minutes', 'দৈনিক চেক-ইন · ২ মিনিট')}
        title={L(
          lang,
          'How was your day, really?',
          'আজকের দিনটা আসলে কেমন ছিল?',
        )}
        sub={L(
          lang,
          'Split your waking time, answer 5 small questions, note mood and panic. Self-reflection only — not a diagnosis.',
          'জেগে থাকা সময় ভাগ করুন, ৫টি ছোট প্রশ্নের উত্তর দিন, মেজাজ ও প্যানিক লিখুন। আত্ম-পর্যবেক্ষণ মাত্র — রোগনির্ণয় নয়।',
        )}
      />
      {cloudPendingWrites && (
        <p role="status" className="mb-4 text-xs leading-relaxed text-mist-500">
          {L(
            lang,
            'Saved on this device — it will sync when you are back online.',
            'এই ডিভাইসে সংরক্ষিত আছে — অনলাইনে ফিরলেই সিঙ্ক হবে।',
          )}
        </p>
      )}
      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist">
        {(
          [
            ['learn', L(lang, 'Learn first', 'আগে শিখুন')],
            ['checkin', L(lang, 'Check-in', 'চেক-ইন')],
            ['charts', L(lang, 'My patterns', 'আমার প্যাটার্ন')],
            ['report', L(lang, 'Report (PDF)', 'প্রতিবেদন (PDF)')],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              tab === id
                ? 'bg-glow-500/30 text-mist-100'
                : 'bg-night-800 text-mist-500'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-xs text-mist-500">
          {L(
            lang,
            `${weekCount} of last 7 days`,
            `শেষ ৭ দিনের ${weekCount} দিন`,
          )}{' '}
          🌱
        </span>
      </div>

      {tab === 'learn' && (
        <div className="space-y-5">
          {LEARN_INTRO.map((s) => (
            <Card key={s.title.en}>
              <SectionTitle>{L(lang, s.title.en, s.title.bn)}</SectionTitle>
              <p className="text-sm leading-relaxed text-mist-500">
                {L(lang, s.body.en, s.body.bn)}
              </p>
            </Card>
          ))}
          <Card>
            <SectionTitle
              sub={L(
                lang,
                'Tap any card in the check-in for its example.',
                'চেক-ইনে যেকোনো কার্ডে চাপ দিলে উদাহরণ পাবেন।',
              )}
            >
              {L(lang, 'The six kinds of time', 'ছয় রকম সময়')}
            </SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              {TIME_CATEGORIES.map((c) => (
                <div key={c.id} className="rounded-2xl bg-night-800/60 p-4">
                  <p className="font-semibold text-mist-100">
                    <span
                      className="mr-2 inline-block h-3 w-3 rounded-sm"
                      style={{ background: c.color }}
                    />
                    {L(lang, c.name.en, c.name.bn)}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-mist-500">
                    {L(lang, c.plain.en, c.plain.bn)}
                  </p>
                  <p className="mt-2 text-sm italic text-mist-400">
                    “{L(lang, c.example.en, c.example.bn)}”
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-mist-500">
              {L(lang, EXAMPLE_DAY.label.en, EXAMPLE_DAY.label.bn)}: {L(lang, 'sleep', 'ঘুম')}{' '}
              {L(lang, `${EXAMPLE_DAY.sleep}h`, `${EXAMPLE_DAY.sleep}ঘ`)} ·{' '}
              {TIME_CATEGORIES.map((c) =>
                L(
                  lang,
                  `${c.name.en} ${EXAMPLE_DAY.time[c.id]}h`,
                  `${c.name.bn} ${EXAMPLE_DAY.time[c.id]}ঘ`,
                ),
              ).join(' · ')}
            </p>
          </Card>
          <Card>
            <SectionTitle>
              {L(lang, 'The five inner voices', 'পাঁচটি ভেতরের কণ্ঠ')}
            </SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              {EGO_STATES.map((s) => (
                <div key={s.id} className="rounded-2xl bg-night-800/60 p-4">
                  <p className="font-semibold text-mist-100">
                    <span
                      className="mr-2 inline-block h-3 w-3 rounded-full"
                      style={{ background: s.color }}
                    />
                    {L(lang, s.name.en, s.name.bn)}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-mist-500">
                    {L(lang, s.plain.en, s.plain.bn)}
                  </p>
                  <p className="mt-2 text-sm italic text-mist-400">
                    {L(lang, s.example.en, s.example.bn)}
                  </p>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <SectionTitle>
              {L(lang, 'Words we use', 'আমরা যে শব্দ ব্যবহার করি')}
            </SectionTitle>
            <dl className="space-y-3">
              {GLOSSARY.map((g) => (
                <div key={g.term.en}>
                  <dt className="text-sm font-semibold text-mist-100">
                    {L(lang, g.term.en, g.term.bn)}
                  </dt>
                  <dd className="text-sm leading-relaxed text-mist-500">
                    {L(lang, g.def.en, g.def.bn)}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <SectionTitle>
              {L(lang, 'Practice & report', 'অনুশীলন ও প্রতিবেদন')}
            </SectionTitle>
            <p className="text-sm leading-relaxed text-mist-500">
              {L(
                lang,
                'Practice the Drama Triangle roles in the Practice tab (Mind-game practice), and turn your saved check-ins into a weekly, monthly or yearly report you can print or save as PDF.',
                'অনুশীলন ট্যাবে ড্রামা ট্রায়াঙ্গল ভূমিকা অনুশীলন করুন (মন-খেলা অনুশীলন), আর সংরক্ষিত চেক-ইন থেকে সাপ্তাহিক, মাসিক বা বার্ষিক প্রতিবেদন বানিয়ে প্রিন্ট বা PDF হিসেবে সংরক্ষণ করুন।',
              )}
            </p>
            <button
              type="button"
              onClick={() => setTab('report')}
              className="mt-3 rounded-full bg-glow-500/25 px-4 py-2 text-sm font-semibold text-glow-300"
            >
              {L(lang, 'Open my report', 'আমার প্রতিবেদন খুলুন')}
            </button>
          </Card>
          <PrimaryButton
            onClick={() => {
              localStorage.setItem(checkinLearnedKey(uid), '1');
              setTab('checkin');
            }}
          >
            {L(
              lang,
              'I understand — start my check-in',
              'বুঝেছি — চেক-ইন শুরু করি',
            )}
          </PrimaryButton>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-5">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label={L(lang, 'Report period', 'প্রতিবেদনের সময়কাল')}
          >
            {(
              [
                ['week', L(lang, 'Weekly', 'সাপ্তাহিক')],
                ['month', L(lang, 'Monthly', 'মাসিক')],
                ['year', L(lang, 'Yearly', 'বার্ষিক')],
              ] as [ReportPeriod, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={period === id}
                onClick={() => setPeriod(id)}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${period === id ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'}`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              disabled={
                !hasReportData ||
                reportStatus === 'loading' ||
                reportStatus === 'error'
              }
              onClick={() =>
                downloadAllCsv(toReportCheckins(checkins), extraData, {
                  period,
                })
              }
              className="ml-auto rounded-full bg-night-800 px-4 py-2 text-sm font-semibold text-mist-300 disabled:opacity-40"
            >
              {L(lang, 'Download CSV', 'CSV ডাউনলোড')}
            </button>
          </div>
          {hasReportData || reportStatus !== 'ready' ? (
            <Suspense
              fallback={
                <p role="status" className="text-sm text-mist-500">
                  {L(lang, 'Loading your report…', 'আপনার প্রতিবেদন লোড হচ্ছে…')}
                </p>
              }
            >
              <ReportView
                checkins={toReportCheckins(checkins)}
                period={period}
                lang={lang}
                extra={extraData}
                status={reportStatus}
              />
            </Suspense>
          ) : (
            <Card>
              <p className="text-sm leading-relaxed text-mist-500">
                {L(
                  lang,
                  'No saved data yet, so there is nothing honest to report. Your report uses check-ins, CBT and quick notes, episodes, sleep and mood logs — add any of those and it will grow from real data. We never fill it with sample data.',
                  'এখনো সংরক্ষিত তথ্য নেই, তাই সত্যি করে প্রতিবেদন দেওয়ার কিছু নেই। প্রতিবেদনে চেক-ইন, CBT ও ছোট নোট, এপিসোড, ঘুম ও মেজাজের লগ — সবই ব্যবহার হয়। আমরা কখনো নমুনা তথ্য ভরি না।',
                )}
              </p>
              <button
                type="button"
                onClick={() => setTab('checkin')}
                className="mt-3 rounded-full bg-glow-500/25 px-4 py-2 text-sm font-semibold text-glow-300"
              >
                {L(lang, 'Start check-in', 'চেক-ইন শুরু করুন')}
              </button>
            </Card>
          )}
        </div>
      )}

      {tab === 'charts' && (
        <div className="space-y-5">
          {backfilledCheckinCount(checkins) > 0 && (
            <p role="status" className="text-sm leading-relaxed text-mist-500">
              {L(
                lang,
                `${backfilledCheckinCount(checkins)} of your ${checkins.length} check-ins were filled in later. They count for the day they describe and are marked “logged later” in the table below — never silently merged as same-day.`,
                `আপনার ${checkins.length}টি চেক-ইনের মধ্যে ${backfilledCheckinCount(checkins)}টি পরে পূরণ করা হয়েছে। সেগুলো যে দিনের কথা সেই দিনের হিসেবেই গণনা হয় এবং নিচের টেবিলে “পরে লেখা” হিসেবে চিহ্নিত — কখনো চুপচাপ একই দিনের বলে মেশানো হয় না।`,
              )}
            </p>
          )}
          <TimeStackedBars checkins={checkins} lang={lang} />
          <EgogramChart checkins={checkins} lang={lang} />
          <CheckInTable checkins={checkins} lang={lang} />
          {!checkins.length && (
            <Card>
              <p className="text-sm text-mist-500">
                {L(
                  lang,
                  'No check-ins yet. Your first one takes 2 minutes — patterns grow from there.',
                  'এখনো চেক-ইন নেই। প্রথমটা ২ মিনিট — সেখান থেকেই প্যাটার্ন গড়ে ওঠে।',
                )}
              </p>
            </Card>
          )}
        </div>
      )}

      {tab === 'checkin' && (
        <div className="space-y-5">
          {/* Last 7 days (#500): a missed day can be filled in
              later, honestly marked as logged later — never
              silently backdated. */}
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={L(
              lang,
              'Choose a day (today or one of the last 7 days)',
              'একটি দিন বেছে নিন (আজ বা শেষ ৭ দিনের একটি)',
            )}
          >
            {checkinSelectableDates(today).map((d, i) => {
              const saved = checkins.find((c) => c.date === d);
              const weekday = new Date(`${d}T12:00:00`).toLocaleDateString(
                lang === 'bn' ? 'bn-BD' : 'en-GB',
                { weekday: 'short' },
              );
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={date === d}
                  onClick={() => switchDate(d)}
                  className={`min-h-11 rounded-full px-3.5 py-2 text-sm font-semibold ${
                    date === d
                      ? 'bg-glow-500/30 text-mist-100'
                      : 'bg-night-800 text-mist-500'
                  }`}
                >
                  {i === 0
                    ? L(lang, 'Today', 'আজ')
                    : i === 1
                      ? L(lang, 'Yesterday', 'গতকাল')
                      : weekday}{' '}
                  · {d.slice(5)}
                  {saved && isBackfilledCheckin(saved)
                    ? ` · ${L(lang, 'logged later', 'পরে লেখা')}`
                    : ''}
                </button>
              );
            })}
          </div>
          {date !== today && (
            <p role="status" className="text-sm leading-relaxed text-mist-500">
              {(() => {
                const saved = checkins.find((c) => c.date === date);
                if (saved && isBackfilledCheckin(saved)) {
                  return L(
                    lang,
                    `This day was filled in later (logged ${localDateKey(new Date(checkinLoggedAt(saved) ?? 0))}), and is marked “logged later” in your history and report.`,
                    `এই দিনটি পরে পূরণ করা হয়েছে (লেখা হয়েছে ${localDateKey(new Date(checkinLoggedAt(saved) ?? 0))}), আর আপনার ইতিহাস ও প্রতিবেদনে “পরে লেখা” হিসেবে চিহ্নিত আছে।`,
                  );
                }
                if (saved) {
                  return L(
                    lang,
                    'You are editing a past day. Its original logged time stays as it was.',
                    'আপনি আগের একটি দিন সম্পাদনা করছেন। এর আসল লেখার সময় আগের মতোই থাকবে।',
                  );
                }
                return L(
                  lang,
                  'Filling in a missed day is welcome — no guilt. It will be marked “logged later” with today’s date, so your history stays honest.',
                  'বাদ যাওয়া দিন পূরণ করা স্বাগত — কোনো অপরাধবোধ নয়। এটি আজকের তারিখসহ “পরে লেখা” হিসেবে চিহ্নিত থাকবে, যাতে আপনার ইতিহাস সৎ থাকে।',
                );
              })()}
            </p>
          )}

          <div>
            <p className="mb-1.5 text-xs font-medium text-mist-500">
              {L(
                lang,
                `Step ${Math.min(checkinPartsDone + 1, 3)} of 3 · ${checkinPartsDone} of 3 parts answered`,
                `ধাপ ${Math.min(checkinPartsDone + 1, 3)} / ৩ · ৩টি অংশের ${checkinPartsDone}টিতে উত্তর দেওয়া হয়েছে`,
              )}
            </p>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-night-800"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={3}
              aria-valuenow={checkinPartsDone}
              aria-label={L(
                lang,
                `Check-in progress: ${checkinPartsDone} of 3 parts answered`,
                `চেক-ইনের অগ্রগতি: ৩টি অংশের ${checkinPartsDone}টিতে উত্তর দেওয়া হয়েছে`,
              )}
            >
              <div
                className="h-full rounded-full bg-glow-400 transition-[width] duration-300"
                style={{ width: `${(checkinPartsDone / 3) * 100}%` }}
              />
            </div>
          </div>

          {(daySummary.panicCount > 0 || daySummary.notPanicCount > 0) && (
            <Card>
              <p
                className="text-sm leading-relaxed text-mist-300"
                role="status"
              >
                {daySummary.panicCount > 0 &&
                  L(
                    lang,
                    `${daySummary.panicCount} panic episode${daySummary.panicCount === 1 ? '' : 's'} logged for this day in the Episode tracker${daySummary.maxIntensity ? ` (strongest ${daySummary.maxIntensity}/10)` : ''}. Saving this check-in keeps them in sync — no double counting.`,
                    `এই দিনের জন্য এপিসোড ট্র্যাকারে ${daySummary.panicCount}টি প্যানিক এপিসোড লেখা আছে${daySummary.maxIntensity ? ` (সবচেয়ে শক্ত ${daySummary.maxIntensity}/১০)` : ''}। এই চেক-ইন সংরক্ষণ করলে দুটো মিলে থাকবে — দ্বিগুণ গণনা হবে না।`,
                  )}
                {daySummary.notPanicCount > 0 &&
                  L(
                    lang,
                    ` ${daySummary.notPanicCount} entr${daySummary.notPanicCount === 1 ? 'y' : 'ies'} marked “not panic / unsure” ${daySummary.notPanicCount === 1 ? 'is' : 'are'} not counted as panic.`,
                    ` ${daySummary.notPanicCount}টি এন্ট্রি “প্যানিক নয় / নিশ্চিত নই” হিসেবে চিহ্নিত — সেগুলো প্যানিক হিসেবে গণনা হয় না।`,
                  )}
              </p>
            </Card>
          )}

          <Card>
            <SectionTitle
              sub={L(
                lang,
                'Sleep has its own log — here we split only waking time.',
                'ঘুমের আলাদা লগ আছে — এখানে শুধু জেগে থাকা সময় ভাগ করি।',
              )}
            >
              {L(
                lang,
                '1 · Where did your waking time go?',
                '১ · জেগে থাকা সময় কোথায় গেছে?',
              )}
            </SectionTitle>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <label className="text-sm font-medium text-mist-300">
                {L(lang, 'Sleep last night (hours)', 'গত রাতে ঘুম (ঘণ্টা)')}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={L(lang, 'less sleep', 'ঘুম কমান')}
                  className="h-11 w-11 shrink-0 rounded-full bg-night-800 text-mist-100"
                  onClick={() => {
                    const s = Math.max(0, draft.sleepHours - 0.5);
                    patch({ sleepHours: s, time: rescaleTime(draft.time, s) });
                  }}
                >
                  −
                </button>
                <span className="w-14 text-center font-bold text-glow-300">
                  {L(lang, `${draft.sleepHours}h`, `${draft.sleepHours}ঘ`)}
                </span>
                <button
                  type="button"
                  aria-label={L(lang, 'more sleep', 'ঘুম বাড়ান')}
                  className="h-11 w-11 shrink-0 rounded-full bg-night-800 text-mist-100"
                  onClick={() => {
                    const s = Math.min(16, draft.sleepHours + 0.5);
                    patch({ sleepHours: s, time: rescaleTime(draft.time, s) });
                  }}
                >
                  +
                </button>
              </div>
              <span className="text-xs text-mist-500">
                {L(
                  lang,
                  `Waking ${waking}h · placed ${allocated}h · left ${remaining}h`,
                  `জেগে ${waking}ঘ · বসানো ${allocated}ঘ · বাকি ${remaining}ঘ`,
                )}
              </span>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-mist-300">
                {L(lang, 'Sleep quality', 'ঘুমের মান')}
              </span>
              {(
                [
                  ['poor', L(lang, 'Poor', 'খারাপ')],
                  ['okay', L(lang, 'Okay', 'মোটামুটি')],
                  ['good', L(lang, 'Good', 'ভালো')],
                  ['great', L(lang, 'Great', 'চমৎকার')],
                ] as [NonNullable<CheckIn['sleepQuality']>, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={draft.sleepQuality === id}
                  onClick={() => patch({ sleepQuality: id })}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                    draft.sleepQuality === id
                      ? 'bg-glow-500/30 text-mist-100'
                      : 'bg-night-800 text-mist-500'
                  }`}
                >
                  {label}
                </button>
              ))}
              <span className="text-xs text-mist-600">
                {L(
                  lang,
                  'Same sleep log as the dashboard card.',
                  'ড্যাশবোর্ড কার্ডের একই ঘুমের লগ।',
                )}
              </span>
            </div>
            <div
              className="mb-4 flex h-4 overflow-hidden rounded-full bg-night-800"
              aria-hidden
            >
              {TIME_CATEGORIES.map((c) =>
                draft.time[c.id] > 0 ? (
                  <div
                    key={c.id}
                    style={{
                      width: `${(draft.time[c.id] / Math.max(1, waking)) * 100}%`,
                      background: c.color,
                    }}
                  />
                ) : null,
              )}
            </div>
            <div className="space-y-3">
              {TIME_CATEGORIES.map((c) => {
                const fu = followUpFor(c.id);
                return (
                  <div key={c.id} className="rounded-2xl bg-night-800/60 p-3">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm"
                        style={{ background: c.color }}
                      />
                      <button
                        type="button"
                        className="text-left text-sm font-semibold text-mist-100"
                        onClick={() =>
                          setShowHelp(showHelp === c.id ? null : c.id)
                        }
                      >
                        {L(lang, c.name.en, c.name.bn)} <span className="text-glow-300">?</span>
                      </button>
                      <span className="ml-auto flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={L(
                            lang,
                            `less ${c.name.en}`,
                            `${c.name.bn} কমান`,
                          )}
                          className="h-11 w-11 shrink-0 rounded-full bg-night-900 text-mist-100"
                          onClick={() =>
                            patch({
                              time: adjustTime(
                                draft.time,
                                c.id,
                                -0.5,
                                draft.sleepHours,
                              ),
                            })
                          }
                        >
                          −
                        </button>
                        <span className="w-12 text-center font-bold text-glow-300">
                          {L(
                            lang,
                            `${draft.time[c.id]}h`,
                            `${draft.time[c.id]}ঘ`,
                          )}
                        </span>
                        <button
                          type="button"
                          aria-label={L(
                            lang,
                            `more ${c.name.en}`,
                            `${c.name.bn} বাড়ান`,
                          )}
                          className="h-11 w-11 shrink-0 rounded-full bg-night-900 text-mist-100"
                          onClick={() =>
                            patch({
                              time: adjustTime(
                                draft.time,
                                c.id,
                                0.5,
                                draft.sleepHours,
                              ),
                            })
                          }
                        >
                          +
                        </button>
                      </span>
                    </div>
                    {showHelp === c.id && (
                      <p className="mt-2 text-sm leading-relaxed text-mist-500">
                        {L(lang, c.plain.en, c.plain.bn)}{' '}
                        <span className="italic">“{L(lang, c.example.en, c.example.bn)}”</span>
                      </p>
                    )}
                    {fu && (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-mist-400">
                          {fu.q}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {fu.opts.map((o) => (
                            <button
                              key={o}
                              type="button"
                              onClick={() =>
                                patch({
                                  followUps: { ...draft.followUps, [c.id]: o },
                                })
                              }
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                                draft.followUps[c.id] === o
                                  ? 'bg-glow-500/30 text-mist-100'
                                  : 'bg-night-900 text-mist-500'
                              }`}
                            >
                              {o}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <SectionTitle
              sub={L(
                lang,
                'About today only. There are no right answers, and no voice is good or bad.',
                'শুধু আজকের বিষয়ে। সঠিক উত্তর নেই, কোনো কণ্ঠ ভালো বা খারাপ নয়।',
              )}
            >
              {L(lang, '2 · Five small questions', '২ · পাঁচটি ছোট প্রশ্ন')}
            </SectionTitle>
            <div className="space-y-4">
              {items.map((item) => {
                const state = EGO_STATES.find((s) => s.id === item.state);
                const val = draft.egogram[item.id];
                const helpId = `${egogramHelpIdPrefix}-egogram-help-${item.id}`;
                const helpOpen = showHelp === item.id;
                return (
                  <div key={item.id}>
                    <p className="text-sm font-medium text-mist-100">
                      {L(lang, item.text.en, item.text.bn)}{' '}
                      <button
                        type="button"
                        className="text-xs text-glow-300"
                        aria-expanded={helpOpen}
                        aria-controls={state ? helpId : undefined}
                        onClick={() =>
                          setShowHelp(helpOpen ? null : item.id)
                        }
                      >
                        ({state?.id} ?)
                      </button>
                    </p>
                    {state && (
                      <p
                        id={helpId}
                        hidden={!helpOpen}
                        className="mt-1 text-sm text-mist-500"
                      >
                        {L(lang, state.plain.en, state.plain.bn)}
                      </p>
                    )}
                    <EgogramRating
                      lang={lang}
                      label={L(lang, item.text.en, item.text.bn)}
                      describedBy={state ? helpId : undefined}
                      value={val}
                      optionLabels={[
                        ...SCALE_LABELS.map((sc, i) =>
                          L(
                            lang,
                            `${state?.name.en ?? item.state}: ${item.text.en} — ${i} of 4, ${sc.en}`,
                            `${state?.name.bn ?? item.state}: ${item.text.bn} — ৪-এর মধ্যে ${i}, ${sc.bn}`,
                          ),
                        ),
                        L(
                          lang,
                          `${state?.name.en ?? item.state}: ${item.text.en} — didn't come up today`,
                          `${state?.name.bn ?? item.state}: ${item.text.bn} — আজ এই পরিস্থিতি আসেনি`,
                        ),
                      ]}
                      onSelect={(next) =>
                        patch({
                          egogram: { ...draft.egogram, [item.id]: next },
                        })
                      }
                    />
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <SectionTitle>
              {L(lang, '3 · Mood, anxiety, panic', '৩ · মেজাজ, উদ্বেগ, প্যানিক')}
            </SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              {sliderRow(
                L(lang, 'Mood today', 'আজকের মেজাজ'),
                draft.mood,
                (v) => patch({ mood: v }),
              )}
              {sliderRow(
                L(lang, 'Anxiety — average', 'উদ্বেগ — গড়'),
                draft.anxietyAvg,
                (v) => patch({ anxietyAvg: v }),
              )}
              {sliderRow(
                L(lang, 'Anxiety — peak', 'উদ্বেগ — সর্বোচ্চ'),
                draft.anxietyPeak,
                (v) => patch({ anxietyPeak: v }),
              )}
              {sliderRow(
                L(lang, 'Anxiety — right now', 'উদ্বেগ — এখন'),
                draft.anxietyNow,
                (v) => patch({ anxietyNow: v }),
              )}
            </div>
            <div className="mt-5">
              <p className="text-sm font-medium text-mist-300">
                {L(lang, 'Panic episode today?', 'আজ প্যানিক এপিসোড হয়েছে?')}
              </p>
              <div className="mt-2 flex gap-2">
                {[false, true].map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    onClick={() =>
                      patch({
                        panic: v
                          ? { ...draft.panic, hadEpisode: true }
                          : emptyPanic(),
                      })
                    }
                    className={`rounded-full px-4 py-2 text-sm font-semibold ${
                      draft.panic.hadEpisode === v
                        ? 'bg-glow-500/30 text-mist-100'
                        : 'bg-night-800 text-mist-500'
                    }`}
                  >
                    {v ? L(lang, 'Yes', 'হ্যাঁ') : L(lang, 'No', 'না')}
                  </button>
                ))}
              </div>
            </div>
            {draft.panic.hadEpisode && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-mist-300">
                  {L(lang, 'Caffeine vs usual', 'সাধারণের তুলনায় ক্যাফেইন')}
                  <select
                    className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                    value={draft.panic.caffeine}
                    onChange={(e) =>
                      patch({
                        panic: {
                          ...draft.panic,
                          caffeine: e.target.value as PanicFields['caffeine'],
                        },
                      })
                    }
                  >
                    <option value="">—</option>
                    <option value="none">{L(lang, 'None', 'নেই')}</option>
                    <option value="usual">{L(lang, 'Usual', 'সাধারণ')}</option>
                    <option value="more">
                      {L(lang, 'More than usual', 'সাধারণের বেশি')}
                    </option>
                  </select>
                </label>
                {(
                  [
                    ['place', L(lang, 'Where were you?', 'কোথায় ছিলেন?')],
                    ['sensation', L(lang, 'First sensation', 'প্রথম অনুভূতি')],
                    ['fearedThought', L(lang, 'Feared thought', 'ভয়ের ভাবনা')],
                    [
                      'avoidance',
                      L(
                        lang,
                        'What did you avoid / escape?',
                        'কী এড়িয়েছেন / ছেড়ে এসেছেন?',
                      ),
                    ],
                    ['whatHelped', L(lang, 'What helped?', 'কী সাহায্য করেছে?')],
                  ] as [keyof PanicFields, string][]
                ).map(([key, label]) => (
                  <label key={key} className="text-sm text-mist-300">
                    {label}
                    <input
                      className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                      value={String(draft.panic[key] ?? '')}
                      onChange={(e) =>
                        patch({
                          panic: { ...draft.panic, [key]: e.target.value },
                        })
                      }
                    />
                  </label>
                ))}
                {sliderRow(
                  L(
                    lang,
                    'Belief in feared thought at peak %',
                    'চূড়ায় ভয়ের ভাবনায় বিশ্বাস %',
                  ),
                  draft.panic.beliefPeak === null
                    ? null
                    : Math.round(draft.panic.beliefPeak / 10),
                  (v) =>
                    patch({ panic: { ...draft.panic, beliefPeak: v * 10 } }),
                )}
                {sliderRow(
                  L(lang, 'Belief now, after %', 'এখন, পরে বিশ্বাস %'),
                  draft.panic.beliefAfter === null
                    ? null
                    : Math.round(draft.panic.beliefAfter / 10),
                  (v) =>
                    patch({ panic: { ...draft.panic, beliefAfter: v * 10 } }),
                )}
                {sliderRow(
                  L(lang, 'Panic intensity (1–10)', 'প্যানিকের তীব্রতা (১–১০)'),
                  draft.panic.intensity ?? null,
                  (v) =>
                    patch({
                      panic: { ...draft.panic, intensity: Math.max(1, v) },
                    }),
                )}
                <label className="text-sm text-mist-300">
                  {L(
                    lang,
                    'Minutes until you felt normal again',
                    'স্বাভাবিক বোধ করতে কত মিনিট লেগেছে',
                  )}
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    step={1}
                    className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                    value={draft.panic.minutesToNormal ?? ''}
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      patch({
                        panic: {
                          ...draft.panic,
                          minutesToNormal:
                            v === ''
                              ? null
                              : Math.min(1440, Math.max(0, Number(v) || 0)),
                        },
                      });
                    }}
                  />
                </label>
              </div>
            )}
            <label className="mt-4 block text-sm text-mist-300">
              {L(
                lang,
                'One line about today (optional)',
                'আজকের বিষয়ে এক লাইন (ঐচ্ছিক)',
              )}
              <textarea
                className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                rows={2}
                value={draft.note}
                onChange={(e) => patch({ note: e.target.value })}
              />
            </label>
            <div className="mt-3">
              <CrisisTextBanner text={draft.note} />
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton onClick={save}>
              {L(lang, 'Save check-in', 'চেক-ইন সংরক্ষণ করুন')}
            </PrimaryButton>
            <button
              type="button"
              onClick={clearDraft}
              className="mt-3 ml-3 rounded-full bg-night-800 px-4 py-2 text-sm font-semibold text-mist-300"
            >
              {L(lang, 'Clear draft', 'খসড়া মুছুন')}
            </button>
            {checkins.some((c) => c.date === date) && (
              <button
                type="button"
                onClick={deleteEntry}
                className="mt-3 ml-3 rounded-full bg-night-800 px-4 py-2 text-sm font-semibold text-rosesoft-300"
              >
                {L(lang, 'Delete this day', 'এই দিনটি মুছুন')}
              </button>
            )}
            {savedMsg && (
              <p className="text-sm text-glow-300" role="status">
                {savedMsg}
              </p>
            )}
          </div>
          <p className="text-xs leading-relaxed text-mist-600">
            {L(
              lang,
              'Private by default: guest check-ins stay on this device; signed-in check-ins sync to your own account. This tool supports self-reflection and does not replace professional or emergency help.',
              'গোপনীয়তা ডিফল্ট: অতিথি চেক-ইন এই ডিভাইসেই থাকে; সাইন-ইন থাকলে নিজের অ্যাকাউন্টে সিঙ্ক হয়। এই টুল আত্ম-পর্যবেক্ষণে সাহায্য করে, পেশাদার বা জরুরি সাহায্যের বিকল্প নয়।',
            )}
          </p>
        </div>
      )}
    </Screen>
  );
}
