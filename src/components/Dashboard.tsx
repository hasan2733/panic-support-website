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
import { addItem } from '../lib/db';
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
  onSignIn,
}: {
  onTab: (t: TabId) => void;
  onMore?: (v: Exclude<MoreView, null>) => void;
  onPanic: () => void;
  onEmergency?: () => void;
  /** Guest state: where the visible Sign-in button should go. */
  onSignIn?: () => void;
}) {
  const { user, logOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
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

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError('');
    try {
      await logOut();
    } catch {
      setSigningOut(false);
      setSignOutError(
        tr(
          'Sign-out did not finish. Check your connection and try again.',
          'সাইন আউট শেষ হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const handleSignIn = () => {
    if (onSignIn) {
      onSignIn();
      return;
    }
    // No explicit route wired (the app shell gates on `user`): clear
    // any stale session so the sign-in screen is what shows next.
    void handleSignOut();
  };

  // Auto-updating hourly quote state
  const [quoteMode, setQuoteMode] = useState<'motivational' | 'islamic'>(
    'motivational',
  );
  // Islamic reflections appear only after explicit opt-in (#125).
  const { optedIn: islamicOptedIn } = useIslamicComfort();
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
  }, [islamicOptedIn, quoteMode, quoteOffset, now]);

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
      ...adminMotivational.map((item) => ({
        id: item.id,
        label: item.subtitle || item.title,
        text: item.body,
        tone: 'gentle' as const,
      })),
      ...base,
    ];
  }, [adminMotivational, motivation.prefs.tone]);
  const timedMotivation = pickTimedItem(motivationPool, quoteOffset, now);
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
      await addItem(uid, 'moodLogs', { mood });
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
    ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });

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
    action?: () => void;
  }[] = [
    {
      id: 'mood',
      label: t('dash.todayMood'),
      value: moodValue,
      done: summary.todayMood !== null,
      action: () => scrollTo(moodCardRef),
    },
    {
      id: 'checkin',
      label: t('dash.todayCheckin'),
      value: summary.checkinDoneToday ? t('dash.done') : t('dash.notYet'),
      done: summary.checkinDoneToday,
      action: onMore ? () => onMore('checkin') : undefined,
    },
    {
      id: 'sleep',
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
          ? tr(`${summary.avgSleep7}h`, `${summary.avgSleep7} ঘণ্টা`)
          : '—',
    },
  ];

  const weekday = (date: Date) =>
    date.toLocaleDateString(language === 'bn' ? 'bn-BD' : undefined, {
      weekday: 'short',
    });

  return (
    <Screen>
      <div className="mx-auto max-w-3xl space-y-8 lg:max-w-5xl xl:max-w-6xl 2xl:max-w-[88rem]">
        {/* Hero: greeting, calm-now, reach-out, mood faces. */}
        <header className="card-surface rise-in rounded-[2rem] bg-glow-500/10 p-6 sm:p-8">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-400">
              {greeting}
            </p>
            {/* Visible account action: sign out when signed in,
                sign in as a guest — never buried in Settings only. */}
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                aria-label={
                  user.email
                    ? tr(
                        `Sign out (${user.email})`,
                        `সাইন আউট করুন (${user.email})`,
                      )
                    : tr('Sign out', 'সাইন আউট করুন')
                }
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-night-700/70 bg-night-950/40 px-4 text-sm font-semibold text-mist-100 hover:border-glow-400/40 hover:text-mist-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {signingOut
                  ? tr('Signing out…', 'সাইন আউট হচ্ছে…')
                  : tr('Sign out', 'সাইন আউট করুন')}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-glow-400/40 bg-glow-400/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-400/25"
              >
                {tr('Sign in', 'সাইন ইন করুন')}
              </button>
            )}
          </div>
          {signOutError && (
            <p
              role="alert"
              className="mb-2 text-xs leading-relaxed text-rosesoft-300"
            >
              {signOutError}
            </p>
          )}
          <h1 className="font-display text-[2rem] font-medium leading-[1.12] text-mist-50 sm:text-[2.5rem]">
            {displayName}
          </h1>
          <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-mist-300">
            {t('dash.sub')}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={onPanic}
              className="inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full bg-glow-400 px-7 text-base font-semibold text-on-accent shadow-[0_10px_28px_rgba(36,56,43,0.16)] transition-transform hover:bg-glow-300 active:scale-[0.99]"
            >
              <IconHelp className="h-5 w-5" />
              {t('games.calmNow')}
            </button>
            {onEmergency && (
              <button
                type="button"
                onClick={onEmergency}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/10 px-5 text-sm font-semibold text-mist-50 hover:bg-rosesoft-300/15"
              >
                <IconHeart className="h-5 w-5 text-rosesoft-300" />
                {t('dash.cardReachTitle')}
              </button>
            )}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-mist-300">
            {t('dash.calmNowBody')}
          </p>

          <div
            ref={moodCardRef}
            className="mt-7 scroll-mt-6 border-t border-night-700/50 pt-5"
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
        </header>

        <LoadErrorNotice message={loadError} />

        {/* Today strip: real state, one tap to fill each tile in. */}
        <section aria-labelledby="dash-today-heading">
          <SectionTitle sub={t('dash.todaySub')}>
            <span id="dash-today-heading">{t('dash.today')}</span>
          </SectionTitle>
          {loading ? (
            <div
              aria-busy="true"
              className="grid grid-cols-2 gap-3 sm:grid-cols-4"
            >
              {todayTiles.map((tile) => (
                <div
                  key={tile.id}
                  className="card-surface min-h-[5.5rem] rounded-3xl p-4"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-mist-300">
                    {tile.label}
                  </div>
                  <div className="mt-2 text-sm text-mist-300">
                    {t('dash.loadingToday')}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {todayTiles.map((tile) => {
                const content = (
                  <>
                    <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-mist-300">
                      {tile.label}
                      {tile.done && (
                        <IconCheck className="h-4 w-4 shrink-0 text-glow-300" />
                      )}
                    </span>
                    <span
                      className={`mt-2 block text-base font-semibold leading-snug ${
                        tile.done ? 'text-mist-50' : 'text-mist-300'
                      }`}
                    >
                      {loadError ? '—' : tile.value}
                    </span>
                  </>
                );
                const className =
                  'card-surface block min-h-[5.5rem] w-full rounded-3xl p-4 text-left';
                return tile.action ? (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={tile.action}
                    aria-label={`${tile.label}: ${tile.value}`}
                    className={`${className} transition-colors hover:border-glow-400/40`}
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
          )}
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
          <SectionTitle sub={t('dash.patternSub')}>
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
                        <div className="font-display text-2xl text-glow-300">
                          {loadError ? '—' : m.value}
                        </div>
                        <div className="mt-1 text-[11px] leading-tight text-mist-300">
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
                          </span>
                        </li>
                      ))}
                    </ol>
                  </Card>
                  {(moods.length > 0 || episodes.length > 0) && (
                    <ProgressTrendChart
                      moods={moods}
                      episodes={episodes}
                      loading={episodesLoading || moodsLoading}
                    />
                  )}
                </>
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
          )}
        </section>

        {/* Toolbox: the sole shortcut block. */}
        <section aria-label={t('dash.toolbox')}>
          <Card>
            <p className="mb-3 text-sm leading-relaxed text-mist-300">
              {t('dash.toolboxSub')}
            </p>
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
              className="min-h-11 rounded-full border border-glow-400/35 bg-glow-500/15 px-4 text-xs font-semibold text-glow-300"
            >
              {t('dash.showEncouragement')}
            </button>
          </Card>
        ) : (
          <Card className="border-glow-400/25 bg-glow-500/10">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-glow-300">
                {windowLabel} · {t('dash.quoteAuto')}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuoteMode('motivational')}
                  aria-pressed={quoteMode === 'motivational'}
                  className={`min-h-11 rounded-full border px-3.5 text-xs font-medium ${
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
                    className={`min-h-11 rounded-full border px-3.5 text-xs font-medium ${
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
                  {timedMotivation.label}
                </p>
                <p className="font-display text-lg leading-relaxed text-mist-50">
                  “{timedMotivation.text}”
                </p>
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
