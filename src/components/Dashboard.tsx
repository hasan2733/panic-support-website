/**
 * Home dashboard, in one predictable mobile-first order:
 * hero (greeting, calm-now, reach-out, mood faces) → today strip →
 * one gentle next step → last-7-days pattern (metrics, trend, sleep) →
 * Toolbox (the sole shortcut block) → timed quote.
 *
 * The old "What do you need?" grid duplicated the nav (and the Toolbox);
 * it is gone. All state shown comes from one pure summary
 * (lib/dashboardSummary) over the live subscriptions, including daily
 * check-ins and sleep lifted up from SleepLogCard, so tiles, streak and
 * pattern always agree.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { useAuth } from '../context/AuthContext';
import { localeForLanguage } from '../i18n/format';
import { preferredScrollBehavior } from '../lib/scroll';
import { applyAmbientBreathing } from '../lib/comfortPrefs';
import { useCollection } from '../hooks/useCollection';
import { useDailyCheckins } from '../hooks/useDailyCheckins';
import { useSiteContent } from '../hooks/useSiteContent';
import type {
  Episode,
  MoodLog,
  MoreView,
  PracticeSession,
  SleepLog,
  TabId,
  ThoughtRecord,
} from '../types';
import { addItem, replaceUserDoc } from '../lib/db';
import {
  MOOD_LABEL_SCORE,
  canonicalMoodByDate,
  localTimezone,
  moodLogId,
  type MoodLogWithId,
} from '../lib/canonicalData';
import { localDateKey } from '../lib/streak';
import {
  smallStepIndexForDate,
  summarizeDashboard,
  type NextStepKind,
} from '../lib/dashboardSummary';
import {
  MOTIVATIONAL_NOTES,
  MOTIVATIONAL_NOTES_BY_TONE,
} from '../data/motivationalNotes';
import { SMALL_STEP_ITEMS } from '../data/smallSteps';
import {
  MotivationalNoteControls,
  useMotivationPreferences,
} from './MotivationalNotes';
import {
  VERIFIED_QURAN_VERSES,
  fetchTimedQuranAyah,
  pickTimedItem,
  type VerifiedQuranQuote,
} from '../lib/timedQuotes';
import { Card, LoadErrorNotice, SafetyNote, Screen, SectionTitle } from './ui';
import {
  IconBook,
  IconCalendarCheck,
  IconChart,
  IconChat,
  IconCheck,
  IconGear,
  IconGround,
  IconHands,
  IconHeart,
  IconHelp,
  IconJournal,
  IconLeaf,
  IconMoon,
  IconMood,
} from './icons';
import ProgressTrendChart from './ProgressTrendChart';
import Toolbox, { type ToolboxTool } from './Toolbox';
import SleepLogCard from './SleepLogCard';
import MoodScale from './MoodScale';
import { useIslamicComfort } from '../context/IslamicComfortContext';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';

const MOOD_LABEL_KEY: Record<MoodLog['mood'], StringKey> = {
  calm: 'dash.moodCalm',
  okay: 'dash.moodOkay',
  anxious: 'dash.moodAnxious',
  tense: 'dash.moodTense',
  low: 'dash.moodLow',
};

export default function Dashboard({
  onTab,
  onMore,
  onPanic,
  onEmergency,
}: {
  onTab: (t: TabId) => void;
  onMore?: (v: Exclude<MoreView, null>) => void;
  onPanic: () => void;
  onEmergency?: () => void;
}) {
  const { user } = useAuth();
  const { t, language, tr } = useLanguage();
  const uid = user?.uid ?? null;
  const {
    items: sessions,
    loading: sessionsLoading,
    error: sessionsError,
  } = useCollection<PracticeSession>(uid, 'practiceSessions');
  const {
    items: records,
    loading: recordsLoading,
    error: recordsError,
  } = useCollection<ThoughtRecord>(uid, 'thoughtRecords');
  const {
    items: episodes,
    loading: episodesLoading,
    error: episodesError,
  } = useCollection<Episode>(uid, 'episodes');
  const {
    items: moods,
    loading: moodsLoading,
    error: moodsError,
  } = useCollection<MoodLog>(uid, 'moodLogs');
  const {
    items: sleepLogs,
    loading: sleepLoading,
    error: sleepError,
  } = useCollection<SleepLog>(uid, 'sleepLogs');
  const {
    checkins,
    loading: checkinsLoading,
    error: checkinsError,
  } = useDailyCheckins(uid);
  const loadError =
    sessionsError ||
    recordsError ||
    episodesError ||
    moodsError ||
    sleepError ||
    checkinsError;
  const loading =
    sessionsLoading ||
    recordsLoading ||
    episodesLoading ||
    moodsLoading ||
    sleepLoading ||
    checkinsLoading;

  // Minute tick: quote rotation and local-midnight rollover of "today".
  const [now, setNow] = useState(() => Date.now());
  // Reduced motion: the timed quote must not auto-rotate (#148). Freeze
  // the quote clock at mount; the manual Next button still works.
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const [quoteFrozenAt] = useState(() => Date.now());
  const quoteNow = reducedMotion ? quoteFrozenAt : now;
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const summary = useMemo(
    () =>
      summarizeDashboard({
        now: new Date(now),
        moods,
        checkins,
        sleepLogs,
        sessions,
        records,
        episodes,
      }),
    [now, moods, checkins, sleepLogs, sessions, records, episodes],
  );

  const hour = new Date(now).getHours();
  const greeting =
    hour < 12
      ? t('dash.goodMorning')
      : hour < 18
        ? t('dash.goodAfternoon')
        : t('dash.goodEvening');
  const displayName =
    user?.displayName || user?.email?.split('@')[0] || tr('Friend', 'বন্ধু');

  // Account actions live outside the hero: sign out in Settings,
  // guest sign in in the header (sm+) and the Settings account card.

  // Auto-updating hourly quote state
  const [quoteMode, setQuoteMode] = useState<'motivational' | 'islamic'>(
    'motivational',
  );
  // Islamic quote tab appears only for the self-selected Islam path (#350).
  const { optedIn: islamicOptedIn, faithChoice } = useIslamicComfort();
  const effectiveQuoteMode = islamicOptedIn ? quoteMode : 'motivational';
  const [quoteOffset, setQuoteOffset] = useState(0);
  const [timedQuran, setTimedQuran] = useState<VerifiedQuranQuote>(() =>
    pickTimedItem(VERIFIED_QURAN_VERSES),
  );

  useEffect(() => {
    if (!islamicOptedIn || quoteMode !== 'islamic') return;
    const controller = new AbortController();
    void fetchTimedQuranAyah(quoteOffset, controller.signal).then(
      ({ quote }) => {
        setTimedQuran(quote);
      },
    );
    return () => controller.abort();
  }, [islamicOptedIn, quoteMode, quoteOffset, quoteNow]);

  // Rotation by LOCAL date: changes at local midnight, not 06:00 Dhaka.
  const smallStepItem =
    SMALL_STEP_ITEMS[
      smallStepIndexForDate(new Date(now), SMALL_STEP_ITEMS.length)
    ];
  const smallStep = tr(smallStepItem.en, smallStepItem.bn);

  const motivation = useMotivationPreferences(uid);
  const { items: adminMotivational } = useSiteContent('motivational');
  const motivationPool = useMemo(() => {
    const base =
      motivation.prefs.tone === 'all'
        ? MOTIVATIONAL_NOTES
        : MOTIVATIONAL_NOTES_BY_TONE[motivation.prefs.tone];
    if (motivation.prefs.tone !== 'all' || adminMotivational.length === 0) {
      return base;
    }
    return [
      ...adminMotivational
        // Faith-tagged motivational items go only to that path;
        // secular/no-choice users never receive them.
        .filter((item) => !item.faithPath || item.faithPath === faithChoice)
        .map((item) => ({
          id: item.id,
          label: item.subtitle || item.title,
          labelBn: item.subtitleBn || item.titleBn || undefined,
          text: item.body,
          textBn: item.bodyBn || undefined,
          tone: 'gentle' as const,
        })),
      ...base,
    ];
  }, [adminMotivational, faithChoice, motivation.prefs.tone]);
  const timedMotivation = pickTimedItem(motivationPool, quoteOffset, quoteNow);
  const windowLabel =
    hour < 12
      ? tr('Morning reflection', 'সকালের ভাবনা')
      : hour < 17
        ? tr('Afternoon reflection', 'দুপুরের ভাবনা')
        : hour < 21
          ? tr('Evening reflection', 'সন্ধ্যার ভাবনা')
          : tr('Night reflection', 'রাতের ভাবনা');

  const [stepError, setStepError] = useState('');
  const [markingStep, setMarkingStep] = useState(false);
  const markStepDone = async () => {
    if (!uid || summary.smallStepDoneToday || markingStep) return;
    setMarkingStep(true);
    setStepError('');
    try {
      await addItem(uid, 'practiceSessions', {
        techniqueId: 'small-step',
        kind: 'small-step',
      });
    } catch {
      setStepError(
        tr(
          'That could not be saved. Please check your connection and try again.',
          'সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setMarkingStep(false);
    }
  };

  const loggedMood =
    summary.todayMood?.kind === 'label' ? summary.todayMood.mood : null;
  const [selectedMood, setSelectedMood] = useState<MoodLog['mood'] | null>(
    null,
  );
  const [moodError, setMoodError] = useState('');
  const moodCardRef = useRef<HTMLDivElement>(null);
  const sleepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedMood(loggedMood);
  }, [loggedMood]);

  const logMood = async (mood: MoodLog['mood']) => {
    if (!uid || mood === selectedMood) return;
    const previous = selectedMood;
    setSelectedMood(mood);
    setMoodError('');
    try {
      // Canonical one-per-date mood_{today}, never an append: a new
      // random-id doc per tap fought the check-in mood doc and
      // inflated trend counts (P1-2).
      const todayKey = localDateKey();
      const existing = canonicalMoodByDate(
        moods as MoodLogWithId[],
      ).get(todayKey);
      const now = Date.now();
      await replaceUserDoc(uid, 'moodLogs', moodLogId(todayKey), {
        mood,
        score: MOOD_LABEL_SCORE[mood],
        source: 'dashboard',
        localDate: todayKey,
        timezone: localTimezone(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
    } catch {
      setSelectedMood(previous);
      setMoodError(
        tr(
          'That check-in could not be saved. Please check your connection and try again.',
          'চেক-ইনটি সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const scrollTo = (ref: React.RefObject<HTMLDivElement | null>) =>
    ref.current?.scrollIntoView?.({
      behavior: preferredScrollBehavior(),
      block: 'start',
    });

  // Toolbox is the sole shortcut block; calm-now and reach-out stay in the
  // hero and are deliberately not pinnable (see lib/toolbox).
  const tool = (
    id: ToolboxTool['id'],
    title: string,
    Icon: ComponentType<{ className?: string }>,
    action: () => void,
  ): ToolboxTool => ({ id, title, Icon, action });
  const tools: ToolboxTool[] = [
    tool('notes', t('dash.cardNotesTitle'), IconJournal, () =>
      onTab('journal'),
    ),
    tool('practice', t('dash.cardPracticeTitle'), IconLeaf, () =>
      onTab('practice'),
    ),
    tool('chat', t('dash.cardChatTitle'), IconChat, () => onTab('chat')),
    ...(onMore
      ? [
          tool('checkin', t('dash.cardCheckinTitle'), IconLeaf, () =>
            onMore('checkin'),
          ),
          tool('faith', t('dash.cardFaithTitle'), IconHands, () =>
            onMore('faith'),
          ),
          tool('episodes', t('dash.cardEpisodesTitle'), IconChart, () =>
            onMore('episodes'),
          ),
          tool('hospitals', t('dash.cardHospitalsTitle'), IconGround, () =>
            onMore('emergency-map'),
          ),
        ]
      : []),
    tool('learn', t('dash.cardLearnTitle'), IconBook, () => onTab('learn')),
    ...(onMore
      ? [
          tool('settings', t('dash.cardSettingsTitle'), IconGear, () =>
            onMore('settings'),
          ),
        ]
      : []),
  ];

  const moodValue = summary.todayMood
    ? summary.todayMood.kind === 'label'
      ? t(MOOD_LABEL_KEY[summary.todayMood.mood])
      : t('dash.moodScore', { score: summary.todayMood.score })
    : t('dash.notYet');
  const todayTiles: {
    id: string;
    label: string;
    value: string;
    done: boolean;
    Icon: ComponentType<{ className?: string }>;
    action?: () => void;
    hint?: string;
  }[] = [
    {
      id: 'mood',
      Icon: IconMood,
      label: t('dash.todayMood'),
      value: moodValue,
      done: summary.todayMood !== null,
      action: () => scrollTo(moodCardRef),
    },
    {
      id: 'checkin',
      Icon: IconCalendarCheck,
      label: t('dash.todayCheckin'),
      value: summary.checkinDoneToday ? t('dash.done') : t('dash.notYet'),
      done: summary.checkinDoneToday,
      action: onMore ? () => onMore('checkin') : undefined,
      // #282: warm empty state for first-time users instead of a bare
      // "Not yet" tile; the tile itself is the one Start action.
      hint:
        !loading && !loadError && checkins.length === 0
          ? tr(
              'Start check-in — your first one takes about 2 minutes',
              'চেক-ইন শুরু করুন — প্রথমটা প্রায় ২ মিনিট লাগে',
            )
          : undefined,
    },
    {
      id: 'sleep',
      Icon: IconMoon,
      label: t('dash.todaySleep'),
      value: summary.sleepToday
        ? t('dash.sleepValue', {
            hours: summary.sleepToday.hours,
            quality: t(`sleep.${summary.sleepToday.quality}` as StringKey),
          })
        : t('dash.notYet'),
      done: summary.sleepToday !== null,
      action: () => scrollTo(sleepRef),
    },
    {
      id: 'practice',
      Icon: IconLeaf,
      label: t('dash.todayPractice'),
      value:
        summary.practicesToday > 0
          ? t('dash.practiceCount', { n: summary.practicesToday })
          : t('dash.notYet'),
      done: summary.practicesToday > 0,
      action: () => onTab('practice'),
    },
  ];

  const isNewUser = !loading && !loadError && !summary.hasAnyData;

  // Guests can check in locally but cannot save mood faces / sleep /
  // small steps to an account, so their next step routes to the check-in.
  const nextKind: NextStepKind =
    !uid && ['mood', 'sleep', 'small-step'].includes(summary.nextStep)
      ? 'checkin'
      : summary.nextStep;
  const nextBody: Record<
    Exclude<NextStepKind, 'small-step' | 'done'>,
    string
  > = {
    mood: t('dash.nextMood'),
    sleep: t('dash.nextSleep'),
    practice: t('dash.nextPractice'),
    checkin:
      !uid && summary.nextStep === 'mood'
        ? t('dash.moodGuest')
        : t('dash.nextCheckin'),
  };
  const nextCta: Record<
    Exclude<NextStepKind, 'small-step' | 'done'>,
    { label: string; action?: () => void }
  > = {
    mood: { label: t('dash.chooseMood'), action: () => scrollTo(moodCardRef) },
    sleep: { label: t('dash.logSleep'), action: () => scrollTo(sleepRef) },
    practice: { label: t('dash.goPractice'), action: () => onTab('practice') },
    checkin: {
      label: t('dash.goCheckin'),
      action: onMore ? () => onMore('checkin') : undefined,
    },
  };

  const metricCards = [
    { label: t('dash.metricStreak'), value: String(summary.streak) },
    {
      label: t('dash.weekActive'),
      value: t('dash.ofSeven', { n: summary.activeDays7 }),
    },
    {
      label: t('dash.weekCheckins'),
      value: t('dash.ofSeven', { n: summary.checkinDays7 }),
    },
    {
      label: t('dash.weekSleepAvg'),
      value:
        summary.avgSleep7 !== null
          ? `${tr(`${summary.avgSleep7}h`, `${summary.avgSleep7} ঘণ্টা`)} · ${t('dash.sleepNights', { n: summary.sleepNights7 })}`
          : '—',
    },
  ];

  useEffect(() => {
    applyAmbientBreathing();
    const onVisibility = () => {
      if (document.hidden)
        document.documentElement.setAttribute('data-page-hidden', 'true');
      else document.documentElement.removeAttribute('data-page-hidden');
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.documentElement.removeAttribute('data-page-hidden');
    };
  }, []);

  const weekday = (date: Date) =>
    date.toLocaleDateString(localeForLanguage(language), {
      weekday: 'short',
    });

  return (
    <Screen>
      {/* #195: slowly breathing ambient wash, Dashboard only. Static
          under reduced motion / Settings toggle off / hidden tab. */}
      <div className="ambient ambient-breathing" aria-hidden="true" />
      <div className="mx-auto max-w-3xl space-y-8 lg:max-w-5xl xl:max-w-6xl 2xl:max-w-[88rem]">
        {/* Hero: greeting + crisis actions + mood, split calmly on laptop & desktop. */}
        <header className="card-surface rise-in rounded-[2rem] bg-glow-500/10 p-6 sm:p-8">
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(20rem,0.92fr)] lg:gap-8 xl:gap-10">
          <div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-300">
                {greeting}
              </p>
              <h1 className="mt-2 break-words font-display text-[2rem] font-medium leading-[1.12] text-mist-50 sm:text-[2.5rem]">
                {displayName}
              </h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {summary.streak > 0 && !loading && !loadError && (
                <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-glow-500/15 px-4 text-sm font-semibold text-glow-300">
                  <IconLeaf className="h-4 w-4" />
                  {summary.streak} · {t('dash.metricStreak')}
                </span>
              )}
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={onPanic}
              className="press-feedback inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full bg-glow-400 px-7 text-base font-semibold text-on-accent shadow-[0_10px_28px_rgba(36,56,43,0.16)] hover:bg-glow-300"
            >
              <IconHelp className="h-5 w-5" />
              {t('games.calmNow')}
            </button>
            {onMore && (
              <button
                type="button"
                onClick={() => onMore('calm-plan')}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-glow-400/40 bg-glow-500/15 px-5 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
              >
                <IconHeart className="h-5 w-5" />
                {tr('My Calm Card', 'আমার শান্ত কার্ড')}
              </button>
            )}
            {onEmergency && (
              <button
                type="button"
                onClick={onEmergency}
                className="press-feedback inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/10 px-5 text-sm font-semibold text-mist-50 hover:bg-rosesoft-300/15"
              >
                <IconHeart className="h-5 w-5 text-rosesoft-300" />
                {t('dash.cardReachTitle')}
              </button>
            )}
          </div>

          </div>
          <div
            ref={moodCardRef}
            className="scroll-mt-6 rounded-3xl border border-night-700/50 bg-night-950/30 p-5"
          >
            <h2
              id="mood-scale-question"
              className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50"
            >
              <IconMood className="h-5 w-5 text-glow-300" />
              {t('dash.moodTitle')}
            </h2>
            {!uid ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <p className="text-sm leading-relaxed text-mist-300">
                  {t('dash.moodGuest')}
                </p>
                {onMore && (
                  <button
                    type="button"
                    onClick={() => onMore('checkin')}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-glow-400/35 bg-glow-400/15 px-4 text-sm font-medium text-glow-300 hover:bg-glow-400/25"
                  >
                    {t('dash.goCheckin')}
                  </button>
                )}
              </div>
            ) : moodsLoading || checkinsLoading ? (
              <p aria-busy="true" className="min-h-11 text-sm text-mist-300">
                {t('dash.loadingToday')}
              </p>
            ) : (
              <>
                <MoodScale
                  value={selectedMood}
                  onChange={logMood}
                  labelledBy="mood-scale-question"
                />
                <p className="mt-3 text-xs leading-relaxed text-mist-300">
                  {selectedMood ? t('dash.moodNoted') : t('dash.moodPrivate')}
                </p>
              </>
            )}
            {moodError && (
              <p
                role="alert"
                className="mt-2 text-xs leading-relaxed text-rosesoft-300"
              >
                {moodError}
              </p>
            )}
          </div>
          </div>
        </header>

        <LoadErrorNotice message={loadError} />

        {/* Today: full-width stat-card row, real state only. */}
        <section aria-labelledby="dash-today-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2
              id="dash-today-heading"
              className="font-display text-xl text-mist-50"
            >
              {t('dash.today')}
            </h2>
            <button
              type="button"
              onClick={() => onTab('practice')}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-400/25"
            >
              <IconLeaf className="h-4 w-4" />
              {t('dash.goPractice')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {todayTiles.map((tile, index) => {
              const TileIcon = tile.Icon;
              const tint =
                index % 2 === 0 ? 'bg-glow-500/12' : 'bg-rosesoft-300/10';
              const content = (
                <>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-keep text-[10px] font-semibold uppercase tracking-[0.02em] text-mist-300 sm:text-[11px] sm:tracking-[0.14em]">
                      {tile.label}
                    </span>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-night-950/30 text-glow-300 sm:h-9 sm:w-9">
                      <TileIcon className="h-5 w-5" />
                    </span>
                  </span>
                  <span
                    className={`mt-3 block break-words font-display text-xl leading-tight sm:text-2xl ${
                      tile.done ? 'text-mist-50' : 'text-mist-300'
                    }`}
                  >
                    {loading
                      ? t('dash.loadingToday')
                      : loadError
                        ? '—'
                        : tile.value}
                  </span>
                  {/* #282: render the warm empty-state hint (e.g. first
                      check-in) instead of leaving the tile bare. */}
                  {tile.hint && !loading && !loadError && (
                    <span className="mt-1 block text-xs leading-relaxed text-glow-300">
                      {tile.hint}
                    </span>
                  )}
                  <span className="mt-1 flex items-center gap-1 text-xs text-mist-300">
                    {tile.done && !loading && (
                      <IconCheck className="h-3.5 w-3.5 text-glow-300" />
                    )}
                    {loading || loadError
                      ? ' '
                      : tile.done
                        ? t('dash.done')
                        : tile.action
                          ? tr('Tap to add', 'যোগ করতে ট্যাপ করুন')
                          : ' '}
                  </span>
                </>
              );
              const className = `card-surface block min-h-[7.5rem] w-full rounded-3xl p-4 text-left ${tint}`;
              return tile.action && !loading ? (
                <button
                  key={tile.id}
                  type="button"
                  onClick={tile.action}
                  className={`${className} press-feedback hover:border-glow-400/40`}
                >
                  {content}
                </button>
              ) : (
                <div key={tile.id} className={className}>
                  {content}
                </div>
              );
            })}
          </div>
        </section>

        {/* One gentle next step (welcome card for new / guest users). */}
        <section aria-labelledby="dash-next-heading">
          <SectionTitle>
            <span id="dash-next-heading">
              {isNewUser ? t('dash.welcomeTitle') : t('dash.nextStep')}
            </span>
          </SectionTitle>
          <Card className="border-glow-400/25 bg-glow-500/10">
            {loading ? (
              <p aria-busy="true" className="min-h-11 text-sm text-mist-300">
                {t('dash.loadingToday')}
              </p>
            ) : isNewUser ? (
              <>
                <p className="leading-relaxed text-mist-100">
                  {uid ? t('dash.welcomeBody') : t('dash.welcomeGuestBody')}
                </p>
                {onMore && (
                  <button
                    type="button"
                    onClick={() => onMore('checkin')}
                    className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 py-2 text-sm font-medium text-glow-300 hover:bg-glow-400/25"
                  >
                    <IconLeaf className="h-4 w-4" />
                    {t('dash.welcomeCta')}
                  </button>
                )}
              </>
            ) : nextKind === 'done' ? (
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-glow-500/15 text-glow-300">
                  <IconCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-lg text-mist-50">
                    {t('dash.nextDoneTitle')}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-mist-300">
                    {t('dash.nextDoneBody')}
                  </p>
                </div>
              </div>
            ) : nextKind === 'small-step' ? (
              <>
                <p className="mb-1 text-xs font-medium text-mist-300">
                  {t('dash.smallStep')}
                </p>
                <p className="mb-4 leading-relaxed text-mist-100">
                  {smallStep}
                </p>
                <button
                  type="button"
                  onClick={markStepDone}
                  disabled={summary.smallStepDoneToday || markingStep}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 py-2 text-sm font-medium text-glow-300 hover:bg-glow-400/25 disabled:opacity-60"
                >
                  <IconCheck className="h-4 w-4" />
                  {summary.smallStepDoneToday
                    ? t('dash.doneToday')
                    : markingStep
                      ? t('dash.saving')
                      : t('dash.markDone')}
                </button>
                {stepError && (
                  <p
                    role="alert"
                    className="mt-2 text-xs leading-relaxed text-rosesoft-300"
                  >
                    {stepError}
                  </p>
                )}
                <p className="mt-3 text-xs leading-relaxed text-mist-300">
                  {t('dash.smallStepNote')}
                </p>
              </>
            ) : (
              <>
                <p className="leading-relaxed text-mist-100">
                  {nextBody[nextKind]}
                </p>
                {nextCta[nextKind].action && (
                  <button
                    type="button"
                    onClick={nextCta[nextKind].action}
                    className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 py-2 text-sm font-medium text-glow-300 hover:bg-glow-400/25"
                  >
                    {nextCta[nextKind].label}
                  </button>
                )}
              </>
            )}
          </Card>
        </section>

        {/* Last 7 days: metrics, day dots, trend, sleep. */}
        <section aria-labelledby="dash-pattern-heading">
          <SectionTitle>
            <span id="dash-pattern-heading">{t('dash.pattern')}</span>
          </SectionTitle>
          {loading ? (
            <Card>
              <p aria-busy="true" className="min-h-11 text-sm text-mist-300">
                {t('dash.loadingToday')}
              </p>
            </Card>
          ) : (
            <div className="space-y-4">
              {isNewUser ? (
                <Card className="text-center">
                  <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-glow-500/12 text-glow-300">
                    <IconLeaf className="h-6 w-6" />
                  </div>
                  <h3 className="font-display text-lg text-mist-50">
                    {t('dash.progressEmptyTitle')}
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-[42ch] text-sm leading-relaxed text-mist-300">
                    {t('dash.progressEmptyBody')}
                  </p>
                </Card>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {metricCards.map((m) => (
                      <Card
                        key={m.label}
                        className="!rounded-2xl !p-3.5 text-center sm:!p-4"
                      >
                        <div className="font-display text-2xl tabular-nums text-glow-300">
                          {loadError ? '—' : m.value}
                        </div>
                        <div className="mt-1 text-xs leading-tight text-mist-300">
                          {m.label}
                        </div>
                      </Card>
                    ))}
                  </div>
                  <Card className="!p-4">
                    <ol
                      className="grid grid-cols-7 gap-1"
                      aria-label={t('dash.pattern')}
                    >
                      {summary.last7.map((day) => (
                        <li
                          key={day.key}
                          className="flex flex-col items-center gap-1.5 py-1"
                        >
                          <span className="text-[11px] font-medium text-mist-300">
                            {weekday(day.date)}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`h-3 w-3 rounded-full ${
                              day.checkin
                                ? 'bg-glow-400 ring-2 ring-glow-400/35'
                                : day.active
                                  ? 'bg-glow-400/70'
                                  : 'bg-night-700'
                            }`}
                          />
                          <span className="sr-only">
                            {day.key}:{' '}
                            {day.active ? t('dash.done') : t('dash.notYet')}
                            {day.checkin
                              ? `, ${t('dash.todayCheckin')} ${t('dash.done')}`
                              : ''}
                            {[
                              day.mood ? t('dash.todayMood') : null,
                              day.sleepHours !== null
                                ? `${t('dash.todaySleep')} ${tr(`${day.sleepHours}h`, `${day.sleepHours} ঘণ্টা`)}`
                                : null,
                              day.practices > 0
                                ? `${t('dash.todayPractice')} ${day.practices}`
                                : null,
                              day.episodes > 0
                                ? `${t('dash.legendEpisodes')} ${day.episodes}`
                                : null,
                            ]
                              .filter(Boolean)
                              .map((part) => `, ${part}`)
                              .join('')}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-mist-300">
                      <li className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0 rounded-full bg-glow-400 ring-2 ring-glow-400/35"
                        />
                        {t('dash.legendCheckin')}
                      </li>
                      <li className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0 rounded-full bg-glow-400/70"
                        />
                        {t('dash.legendActive')}
                      </li>
                      <li className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0 rounded-full bg-night-700"
                        />
                        {t('dash.legendNone')}
                      </li>
                    </ul>
                  </Card>
                  <div
                    className={
                      moods.length > 0 || episodes.length > 0
                        ? 'grid items-start gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)]'
                        : ''
                    }
                  >
                    {(moods.length > 0 || episodes.length > 0) && (
                      <ProgressTrendChart
                        moods={moods}
                        episodes={episodes}
                        checkins={checkins}
                        loading={episodesLoading || moodsLoading}
                      />
                    )}
                    <div ref={sleepRef} className="scroll-mt-6">
                      <SleepLogCard
                        uid={uid}
                        moods={moods}
                        sleepLogs={sleepLogs}
                        loading={sleepLoading}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* Toolbox: the sole shortcut block. */}
        <section aria-label={t('dash.toolbox')}>
          <Card>
            <Toolbox tools={tools} />
          </Card>
        </section>

        {/* Timed quote */}
        {motivation.prefs.hidden && effectiveQuoteMode === 'motivational' ? (
          <Card className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-mist-300">{t('dash.hiddenNotes')}</p>
            <button
              type="button"
              onClick={() => void motivation.update({ hidden: false })}
              className="min-h-11 min-w-11 rounded-full border border-glow-400/35 bg-glow-500/15 px-4 text-xs font-semibold text-glow-300"
            >
              {t('dash.showEncouragement')}
            </button>
          </Card>
        ) : (
          <Card className="border-glow-400/25 bg-glow-500/10">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-glow-300">
                {windowLabel} · {reducedMotion ? tr('auto-updates paused (reduced motion)', 'স্বয়ংক্রিয় আপডেট বন্ধ আছে (কম গতি)') : t('dash.quoteAuto')}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuoteMode('motivational')}
                  aria-pressed={quoteMode === 'motivational'}
                  className={`min-h-11 min-w-11 rounded-full border px-3.5 text-xs font-medium ${
                    quoteMode === 'motivational'
                      ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                      : 'border-night-700 text-mist-300 hover:text-mist-50'
                  }`}
                >
                  {t('dash.motivational')}
                </button>
                {islamicOptedIn && (
                  <button
                    type="button"
                    onClick={() => setQuoteMode('islamic')}
                    aria-pressed={quoteMode === 'islamic'}
                    className={`min-h-11 min-w-11 rounded-full border px-3.5 text-xs font-medium ${
                      quoteMode === 'islamic'
                        ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                        : 'border-night-700 text-mist-300 hover:text-mist-50'
                    }`}
                  >
                    {t('dash.quoteIslamic')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQuoteOffset((o) => o + 1)}
                  className="min-h-11 rounded-full border border-night-700 px-3.5 text-xs font-medium text-mist-300 hover:text-mist-50"
                >
                  {t('dash.next')}
                </button>
              </div>
            </div>

            {effectiveQuoteMode === 'motivational' ? (
              <>
                <p className="mb-1 text-xs font-medium text-mist-300">
                  {language === 'bn' && timedMotivation.labelBn
                    ? timedMotivation.labelBn
                    : timedMotivation.label}
                </p>
                <p className="max-w-[68ch] font-display text-lg leading-relaxed text-mist-50">
                  “
                  {language === 'bn' && timedMotivation.textBn
                    ? timedMotivation.textBn
                    : timedMotivation.text}
                  ”
                </p>
                {language === 'bn' && !timedMotivation.textBn && (
                  <p className="mt-1 text-xs text-mist-500">
                    বাংলা অনুবাদ এখনো যোগ করা হয়নি; ওপরে ইংরেজি দেওয়া আছে।
                  </p>
                )}
                <MotivationalNoteControls
                  note={timedMotivation}
                  prefs={motivation.prefs}
                  loading={motivation.loading}
                  saveError={motivation.saveError}
                  update={motivation.update}
                  onToneChange={() => setQuoteOffset(0)}
                />
              </>
            ) : (
              <>
                <p className="mb-2 text-xs font-medium text-glow-300">
                  {timedQuran.reference}
                </p>
                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic mb-2 text-right text-xl leading-[2] text-mist-50"
                >
                  {timedQuran.arabic}
                </p>
                <p className="text-sm italic leading-relaxed text-mist-100">
                  “{timedQuran.english}”
                </p>
                {onMore && (
                  <button
                    type="button"
                    onClick={() => onMore('faith')}
                    className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline"
                  >
                    {t('dash.quoteFaithLink')}
                  </button>
                )}
              </>
            )}
          </Card>
        )}

        <SafetyNote compact />
      </div>
    </Screen>
  );
}
