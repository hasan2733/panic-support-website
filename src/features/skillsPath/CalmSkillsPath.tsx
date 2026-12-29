/**
 * Calm Skills Path — guided 14-day CBT-style self-help journey.
 *
 * Restrained, calm UI using existing design tokens only (no hard-coded
 * hex colors, no excessive glow, no streaks or missed-day penalties).
 * Reuses existing practice tools via callbacks rather than duplicating
 * breathing/grounding engines. Keeps exactly one visible tel:999 and
 * one Kaan Pete Roi pill via CrisisPillStrip.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { needsEmailVerification } from '../../lib/emailVerification';
import { CrisisPillStrip } from '../../components/CrisisPills';
import { Card, GhostButton, PrimaryButton } from '../../components/ui';
import { IconCheck, IconMoon, IconSun } from '../../components/icons';
import { useAppearance } from '../../context/AppearanceContext';
import {
  CALM_SKILLS_DAYS,
  SKILL_CATEGORY_LABELS,
  TOTAL_SKILL_DAYS,
  getSkillDay,
  type PracticeTarget,
  type SkillDay,
} from './calmSkillsContent';
import {
  MAX_REFLECTION_LENGTH,
  completeDay,
  getDayReflection,
  getDayStatus,
  getProgressSummary,
  isDayUnlocked,
  markDayOpened,
  saveReflection,
  type DayStatus,
} from './calmSkillsStore';
import { useCalmSkillsSync } from './useCalmSkillsSync';

type ViewMode = 'overview' | 'lesson' | 'summary';

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBnNum = (n: number) =>
  String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);

export interface CalmSkillsPathProps {
  onClose?: () => void;
  onOpenPractice?: (target: PracticeTarget) => void;
}

function StatusBadge({ status, redoCount }: { status: DayStatus; redoCount?: number }) {
  const { tr } = useLanguage();
  if (status === 'done') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-glow-400/40 bg-glow-500/15 px-2.5 py-0.5 text-xs font-semibold text-glow-300">
        <IconCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {redoCount && redoCount > 0
            ? tr(`Done (${redoCount + 1}×)`, `সম্পন্ন (${toBnNum(redoCount + 1)} বার)`)
            : tr('Done', 'সম্পন্ন')}
        </span>
      </span>
    );
  }
  if (status === 'current') {
    return (
      <span className="inline-flex items-center rounded-full border border-glow-400 bg-glow-400/20 px-2.5 py-0.5 text-xs font-semibold text-mist-50">
        {tr('Current', 'চলমান')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-night-700 bg-night-950/60 px-2.5 py-0.5 text-xs font-medium text-mist-500">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3 w-3 shrink-0"
        aria-hidden="true"
      >
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <span>{tr('Locked', 'তালাবদ্ধ')}</span>
    </span>
  );
}

export default function CalmSkillsPath({
  onClose,
  onOpenPractice,
}: CalmSkillsPathProps = {}) {
  const { tr, language, setLanguage } = useLanguage();
  const bn = language === 'bn';
  const { theme, setTheme } = useAppearance();
  const { user } = useAuth();
  const verifiedUid =
    user && !needsEmailVerification(user) ? user.uid : null;

  const { state, commit, syncError } = useCalmSkillsSync(verifiedUid);
  const summary = useMemo(() => getProgressSummary(state), [state]);

  const [view, setView] = useState<ViewMode>('overview');
  const [selectedDayNum, setSelectedDayNum] = useState<number>(1);
  const [draftReflection, setDraftReflection] = useState('');
  const [feedback, setFeedback] = useState('');
  const [practiceHint, setPracticeHint] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastNavRef = useRef<{ view: ViewMode; day: number }>({
    view: 'overview',
    day: 1,
  });

  const selectedDay: SkillDay | undefined = getSkillDay(selectedDayNum);
  const selectedStatus = getDayStatus(state, selectedDayNum);
  const selectedProgress = state.completedDays[String(selectedDayNum)];

  // Keep draft synced when opening a different day.
  useEffect(() => {
    if (view === 'lesson') {
      setDraftReflection(getDayReflection(state, selectedDayNum));
      setFeedback('');
      setPracticeHint('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selectedDayNum]);

  // Scroll to top and focus the heading only on actual view/day changes (StrictMode-safe).
  useEffect(() => {
    const prev = lastNavRef.current;
    if (prev.view === view && prev.day === selectedDayNum) return;
    lastNavRef.current = { view, day: selectedDayNum };
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [view, selectedDayNum]);

  const isDark = theme === 'night' || theme === 'midnight';
  const toggleTheme = () => setTheme(isDark ? 'day' : 'night');
  const toggleLang = () => setLanguage(bn ? 'en' : 'bn');
  const fmt = (n: number) => (bn ? toBnNum(n) : String(n));

  const openDay = (dayNum: number) => {
    if (!isDayUnlocked(state, dayNum)) return;
    setSelectedDayNum(dayNum);
    setView('lesson');
    commit((prev) => markDayOpened(prev, dayNum));
  };

  const handleSaveReflection = () => {
    commit((prev) => saveReflection(prev, selectedDayNum, draftReflection));
    setFeedback(
      tr(
        'Reflection saved on this device.',
        'আপনার প্রতিফলন এই ডিভাইসে সংরক্ষিত হয়েছে।',
      ),
    );
  };

  const handleCompleteDay = () => {
    const wasDone = selectedStatus === 'done';
    commit((prev) => completeDay(prev, selectedDayNum, draftReflection));
    if (wasDone) {
      setFeedback(
        tr(
          `Day ${selectedDayNum} updated. You can revisit anytime.`,
          `দিন ${toBnNum(selectedDayNum)} হালনাগাদ হয়েছে। যেকোনো সময় আবার দেখতে পারবেন।`,
        ),
      );
    } else if (selectedDayNum < TOTAL_SKILL_DAYS) {
      setFeedback(
        tr(
          `Day ${selectedDayNum} complete. Day ${selectedDayNum + 1} is now unlocked.`,
          `দিন ${toBnNum(selectedDayNum)} সম্পন্ন হয়েছে। এখন দিন ${toBnNum(selectedDayNum + 1)} খুলে গেছে।`,
        ),
      );
    } else {
      setFeedback(
        tr(
          'All 14 days complete. View your summary anytime.',
          '১৪টি দিনই সম্পন্ন হয়েছে। যেকোনো সময় সারাংশ দেখতে পারেন।',
        ),
      );
    }
  };

  const handleLaunchPractice = (target: PracticeTarget) => {
    if (onOpenPractice) {
      onOpenPractice(target);
      return;
    }
    setPracticeHint(
      tr(
        'Return to Practice Studio or the main menu to open this tool.',
        'এই টুলটি খুলতে প্র্যাকটিস স্টুডিও অথবা মূল মেনুতে ফিরে যান।',
      ),
    );
  };

  const nextUnlockedDay =
    selectedDayNum < TOTAL_SKILL_DAYS && isDayUnlocked(state, selectedDayNum + 1)
      ? selectedDayNum + 1
      : null;

  return (
    <div className="min-h-dvh bg-night-950 text-mist-50">
      {/* Compact top bar — no duplicate tel:999 here (CrisisPillStrip owns the single pill). */}
      <header className="sticky top-0 z-30 border-b border-night-700/70 bg-night-950/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-14 max-w-5xl items-center justify-between gap-2 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {view !== 'overview' ? (
              <button
                type="button"
                onClick={() => setView('overview')}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-night-700 bg-night-900 px-3 text-sm font-medium text-mist-100 hover:bg-night-850"
                aria-label={tr('Back to all 14 days', 'সব ১৪ দিনে ফিরুন')}
              >
                <span aria-hidden="true">←</span>
                <span className="ml-1.5 hidden sm:inline">
                  {tr('Path', 'পথ')}
                </span>
              </button>
            ) : onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-night-700 bg-night-900 px-3 text-sm font-medium text-mist-100 hover:bg-night-850"
                aria-label={tr('Back to app', 'অ্যাপে ফিরুন')}
              >
                <span aria-hidden="true">←</span>
                <span className="ml-1.5 hidden sm:inline">
                  {tr('Back', 'ফিরুন')}
                </span>
              </button>
            ) : null}
            <div className="min-w-0">
              <p className="truncate font-display text-base font-medium text-mist-50 sm:text-lg">
                {tr('Calm Skills Path', 'শান্ত দক্ষতার পথ')}
              </p>
              <p className="truncate text-xs text-mist-500">
                {tr(
                  `${summary.completedCount} of ${TOTAL_SKILL_DAYS} days done`,
                  `${toBnNum(TOTAL_SKILL_DAYS)} দিনের মধ্যে ${toBnNum(summary.completedCount)}টি সম্পন্ন`,
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleLang}
              aria-label={
                bn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'
              }
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-night-700 bg-night-900 px-3 text-xs font-semibold text-mist-100 hover:bg-night-850"
            >
              {bn ? 'EN' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                isDark
                  ? tr('Switch to light theme', 'হালকা থিমে যান')
                  : tr('Switch to dark theme', 'ডার্ক থিমে যান')
              }
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-night-700 bg-night-900 text-mist-100 hover:bg-night-850"
            >
              {isDark ? (
                <IconSun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <IconMoon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl px-4 pb-16 pt-5 sm:px-6"
      >
        {/* Single crisis strip (1 tel:999 + 1 Kaan Pete Roi pill). */}
        <CrisisPillStrip className="mb-5" />

        {syncError && verifiedUid && (
          <p
            role="status"
            className="mb-4 rounded-2xl border border-night-700 bg-night-900 px-4 py-3 text-xs text-mist-300"
          >
            {tr(
              'Offline or sync unavailable — progress is saved safely on this device and will sync when back online.',
              'অফলাইন বা সিঙ্ক এখন উপলব্ধ নয় — অগ্রগতি নিরাপদে এই ডিভাইসে সংরক্ষিত আছে এবং সংযোগ ফিরলে সিঙ্ক হবে।',
            )}
          </p>
        )}

        {/* ==================== OVERVIEW VIEW ==================== */}
        {view === 'overview' && (
          <div className="space-y-6">
            <section className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-300">
                {tr('14-day self-help journey', '১৪ দিনের স্ব-সহায়তা যাত্রা')}
              </p>
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-2xl font-medium leading-tight text-mist-50 outline-none sm:text-3xl"
              >
                {tr(
                  'One calm skill at a time',
                  'একবারে একটি শান্ত দক্ষতা',
                )}
              </h1>
              <p className="max-w-[62ch] text-sm leading-relaxed text-mist-300">
                {tr(
                  'Short 2–3 minute CBT-style lessons paired with tools already in this app. Move at your own pace — days unlock by completion, not by calendar. Missing a day never resets or penalizes anything, and you can redo any finished day anytime.',
                  'এই অ্যাপে থাকা টুলগুলোর সঙ্গে যুক্ত ২–৩ মিনিটের ছোট CBT-ধাঁচের পাঠ। নিজের গতিতে এগিয়ে যান — দিনগুলো ক্যালেন্ডার দেখে নয়, সম্পন্ন করার পর খোলে। কোনো দিন বাদ পড়লেও কিছু রিসেট হবে না, আর শেষ করা যেকোনো দিন আপনি যেকোনো সময় আবার করতে পারেন।',
                )}
              </p>
            </section>

            {/* Progress summary card */}
            <Card>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-mist-50">
                      {tr(
                        `${summary.completedCount} of ${TOTAL_SKILL_DAYS} days completed`,
                        `${toBnNum(TOTAL_SKILL_DAYS)} দিনের মধ্যে ${toBnNum(summary.completedCount)}টি সম্পন্ন`,
                      )}
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-glow-300">
                      {fmt(summary.percent)}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={tr('Calm Skills Path progress', 'শান্ত দক্ষতার পথের অগ্রগতি')}
                    aria-valuemin={0}
                    aria-valuemax={TOTAL_SKILL_DAYS}
                    aria-valuenow={summary.completedCount}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-night-800"
                  >
                    <div
                      className="h-full rounded-full bg-glow-400 transition-[width] duration-300"
                      style={{ width: `${summary.percent}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-mist-500">
                    {verifiedUid
                      ? tr(
                          'Synced privately with your account. No streaks or guilt.',
                          'আপনার অ্যাকাউন্টে ব্যক্তিগতভাবে সিঙ্ক হয়। কোনো স্ট্রিক বা চাপ নেই।',
                        )
                      : tr(
                          'Saved locally on this device (guest mode). No streaks or guilt.',
                          'এই ডিভাইসে স্থানীয়ভাবে সংরক্ষিত (অতিথি মোড)। কোনো স্ট্রিক বা চাপ নেই।',
                        )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {summary.currentDay !== null ? (
                    <PrimaryButton
                      className="!w-auto"
                      onClick={() => openDay(summary.currentDay!)}
                    >
                      {summary.completedCount === 0
                        ? tr('Start Day 1', 'দিন ১ শুরু করুন')
                        : tr(
                            `Continue Day ${summary.currentDay}`,
                            `দিন ${toBnNum(summary.currentDay)} চালিয়ে যান`,
                          )}
                    </PrimaryButton>
                  ) : (
                    <PrimaryButton
                      className="!w-auto"
                      onClick={() => setView('summary')}
                    >
                      {tr('View summary', 'সারাংশ দেখুন')}
                    </PrimaryButton>
                  )}
                  {summary.completedCount > 0 && summary.currentDay !== null && (
                    <GhostButton
                      className="!w-auto"
                      onClick={() => setView('summary')}
                    >
                      {tr('Summary', 'সারাংশ')}
                    </GhostButton>
                  )}
                </div>
              </div>
            </Card>

            {/* Day cards grid */}
            <section aria-label={tr('All 14 days', 'সব ১৪ দিন')}>
              <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CALM_SKILLS_DAYS.map((item) => {
                  const status = getDayStatus(state, item.day);
                  const unlocked = status !== 'locked';
                  const prog = state.completedDays[String(item.day)];
                  const catLabel = bn
                    ? SKILL_CATEGORY_LABELS[item.category].bn
                    : SKILL_CATEGORY_LABELS[item.category].en;
                  const titleText = bn ? item.title.bn : item.title.en;
                  const taglineText = bn ? item.tagline.bn : item.tagline.en;

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={!unlocked}
                        onClick={() => openDay(item.day)}
                        aria-current={status === 'current' ? 'step' : undefined}
                        aria-label={tr(
                          `Day ${item.day}: ${item.title.en} (${status})`,
                          `দিন ${toBnNum(item.day)}: ${item.title.bn} (${
                            status === 'done'
                              ? 'সম্পন্ন'
                              : status === 'current'
                                ? 'চলমান'
                                : 'তালাবদ্ধ'
                          })`,
                        )}
                        className={`flex h-full min-h-36 w-full flex-col items-start rounded-3xl border p-4 text-left transition-colors ${
                          status === 'current'
                            ? 'border-glow-400 bg-night-900 hover:bg-night-850'
                            : status === 'done'
                              ? 'border-glow-400/35 bg-night-900/90 hover:bg-night-850'
                              : 'cursor-not-allowed border-night-700/60 bg-night-950/50 opacity-70'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-semibold tabular-nums text-mist-300">
                            {tr(
                              `Day ${item.day}`,
                              `দিন ${toBnNum(item.day)}`,
                            )}
                          </span>
                          <StatusBadge status={status} redoCount={prog?.redoCount} />
                        </div>
                        <h2
                          lang={bn ? 'bn' : undefined}
                          className={`mt-2.5 text-base font-semibold leading-snug text-mist-50 ${bn ? 'font-bengali' : ''}`}
                        >
                          {titleText}
                        </h2>
                        <p
                          lang={bn ? 'bn' : undefined}
                          className={`mt-1.5 text-xs leading-relaxed text-mist-500 ${bn ? 'font-bengali' : ''}`}
                        >
                          {taglineText}
                        </p>
                        <div className="mt-auto flex w-full items-center justify-between gap-2 pt-3 text-xs text-mist-500">
                          <span>{catLabel}</span>
                          <span>
                            {tr(
                              `${item.readMinutes} min read`,
                              `${toBnNum(item.readMinutes)} মিনিট পড়া`,
                            )}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>

            <p className="text-xs leading-relaxed text-mist-500">
              {tr(
                'Self-help education only — not medical diagnosis, psychotherapy, treatment, or medication advice. If symptoms are new, severe, chest-related, or worry you, seek urgent medical evaluation or call 999 first.',
                'কেবল স্ব-সহায়তা শিক্ষা — এটি রোগ নির্ণয়, সাইকোথেরাপি, চিকিৎসা বা ওষুধের পরামর্শ নয়। কোনো লক্ষণ নতুন, তীব্র, বুক-সম্পর্কিত বা উদ্বেগজনক হলে প্রথমে জরুরি চিকিৎসা নিন অথবা 999-এ কল করুন।',
              )}
            </p>
          </div>
        )}

        {/* ==================== LESSON VIEW ==================== */}
        {view === 'lesson' && selectedDay && (
          <article className="mx-auto max-w-2xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-night-700 bg-night-900 px-3 py-1 text-xs font-semibold text-mist-300">
                  {tr(
                    `Day ${selectedDay.day} of ${TOTAL_SKILL_DAYS}`,
                    `দিন ${toBnNum(selectedDay.day)} / ${toBnNum(TOTAL_SKILL_DAYS)}`,
                  )}
                </span>
                <span className="text-xs text-mist-500">
                  {bn
                    ? SKILL_CATEGORY_LABELS[selectedDay.category].bn
                    : SKILL_CATEGORY_LABELS[selectedDay.category].en}{' '}
                  ·{' '}
                  {tr(
                    `${selectedDay.readMinutes} min read`,
                    `${toBnNum(selectedDay.readMinutes)} মিনিট পড়া`,
                  )}
                </span>
              </div>
              <StatusBadge
                status={selectedStatus}
                redoCount={selectedProgress?.redoCount}
              />
            </div>

            <div className="space-y-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                lang={bn ? 'bn' : undefined}
                className={`font-display text-2xl font-medium leading-tight text-mist-50 outline-none sm:text-3xl ${bn ? 'font-bengali' : ''}`}
              >
                {bn ? selectedDay.title.bn : selectedDay.title.en}
              </h1>
              <p
                lang={bn ? 'bn' : undefined}
                className={`text-sm leading-relaxed text-mist-300 ${bn ? 'font-bengali' : ''}`}
              >
                {bn ? selectedDay.tagline.bn : selectedDay.tagline.en}
              </p>
            </div>

            {/* Lesson body */}
            <Card className="space-y-3.5">
              {(bn ? selectedDay.paragraphs.bn : selectedDay.paragraphs.en).map(
                (para, idx) => (
                  <p
                    key={idx}
                    lang={bn ? 'bn' : undefined}
                    className={`text-sm leading-relaxed text-mist-100 sm:text-[15px] ${bn ? 'font-bengali' : ''}`}
                  >
                    {para}
                  </p>
                ),
              )}

              <div className="rounded-2xl border border-glow-400/30 bg-glow-500/10 p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-glow-300">
                  {tr('Key takeaway', 'মূল কথা')}
                </p>
                <p
                  lang={bn ? 'bn' : undefined}
                  className={`mt-1 text-sm leading-relaxed text-mist-50 ${bn ? 'font-bengali' : ''}`}
                >
                  {bn
                    ? selectedDay.keyTakeaway.bn
                    : selectedDay.keyTakeaway.en}
                </p>
              </div>
            </Card>

            {/* Optional safety note (Day 1, 7, 8, 14) */}
            {selectedDay.safetyNote && (
              <div
                role="note"
                className="rounded-2xl border border-rosesoft-300/40 bg-rosesoft-300/10 p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-rosesoft-300">
                  {tr('Safety reminder', 'নিরাপত্তা স্মরণ')}
                </p>
                <p
                  lang={bn ? 'bn' : undefined}
                  className={`mt-1 text-sm leading-relaxed text-mist-100 ${bn ? 'font-bengali' : ''}`}
                >
                  {bn ? selectedDay.safetyNote.bn : selectedDay.safetyNote.en}
                </p>
              </div>
            )}

            {/* Guided practice launch (reuses existing app tools) */}
            <Card>
              <p className="text-xs font-semibold uppercase tracking-wide text-glow-300">
                {tr('Guided practice', 'নির্দেশিত অনুশীলন')}
              </p>
              <p
                lang={bn ? 'bn' : undefined}
                className={`mt-1.5 text-sm leading-relaxed text-mist-100 ${bn ? 'font-bengali' : ''}`}
              >
                {bn
                  ? selectedDay.practice.instruction.bn
                  : selectedDay.practice.instruction.en}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <GhostButton
                  onClick={() => handleLaunchPractice(selectedDay.practice.target)}
                >
                  {bn
                    ? selectedDay.practice.label.bn
                    : selectedDay.practice.label.en}{' '}
                  <span aria-hidden="true">→</span>
                </GhostButton>
              </div>
              {practiceHint && (
                <p role="status" className="mt-2 text-xs text-mist-500">
                  {practiceHint}
                </p>
              )}
            </Card>

            {/* Tiny reflection prompt */}
            <Card>
              <label htmlFor="calm-skill-reflection" className="block">
                <span className="text-xs font-semibold uppercase tracking-wide text-glow-300">
                  {tr('Tiny reflection (optional)', 'ছোট প্রতিফলন (ঐচ্ছিক)')}
                </span>
                <span
                  lang={bn ? 'bn' : undefined}
                  className={`mt-1 block text-sm leading-relaxed text-mist-100 ${bn ? 'font-bengali' : ''}`}
                >
                  {bn
                    ? selectedDay.reflectionPrompt.bn
                    : selectedDay.reflectionPrompt.en}
                </span>
              </label>
              <textarea
                id="calm-skill-reflection"
                value={draftReflection}
                onChange={(e) => setDraftReflection(e.target.value)}
                rows={3}
                maxLength={MAX_REFLECTION_LENGTH}
                placeholder={
                  bn
                    ? selectedDay.reflectionPlaceholder.bn
                    : selectedDay.reflectionPlaceholder.en
                }
                className="mt-3 w-full rounded-2xl border border-night-700 bg-night-950 px-3.5 py-2.5 text-sm text-mist-50 placeholder:text-mist-500"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <GhostButton onClick={handleSaveReflection}>
                  {tr('Save reflection', 'প্রতিফলন সংরক্ষণ করুন')}
                </GhostButton>
                <span className="text-xs text-mist-500 tabular-nums">
                  {fmt(draftReflection.length)}/{fmt(MAX_REFLECTION_LENGTH)}
                </span>
              </div>
            </Card>

            {feedback && (
              <p
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-glow-400/35 bg-glow-500/15 px-4 py-3 text-sm font-medium text-mist-50"
              >
                {feedback}
              </p>
            )}

            {/* Complete / Redo / Next actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <PrimaryButton className="!w-auto" onClick={handleCompleteDay}>
                {selectedStatus === 'done'
                  ? tr(
                      `Save & finish Day ${selectedDay.day} again`,
                      `সংরক্ষণ ও দিন ${toBnNum(selectedDay.day)} আবার সম্পন্ন করুন`,
                    )
                  : tr(
                      `Mark Day ${selectedDay.day} complete`,
                      `দিন ${toBnNum(selectedDay.day)} সম্পন্ন করুন`,
                    )}
              </PrimaryButton>
              {nextUnlockedDay !== null && (
                <GhostButton onClick={() => openDay(nextUnlockedDay)}>
                  {tr(
                    `Next: Day ${nextUnlockedDay}`,
                    `পরবর্তী: দিন ${toBnNum(nextUnlockedDay)}`,
                  )}{' '}
                  <span aria-hidden="true">→</span>
                </GhostButton>
              )}
              {selectedStatus === 'done' && selectedDay.day === TOTAL_SKILL_DAYS && (
                <GhostButton onClick={() => setView('summary')}>
                  {tr('View summary', 'সারাংশ দেখুন')}
                </GhostButton>
              )}
              <GhostButton onClick={() => setView('overview')}>
                {tr('Back to path', 'পথে ফিরুন')}
              </GhostButton>
            </div>
          </article>
        )}

        {/* ==================== SUMMARY VIEW ==================== */}
        {view === 'summary' && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-300">
                {tr('Your progress summary', 'আপনার অগ্রগতির সারাংশ')}
              </p>
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-2xl font-medium text-mist-50 outline-none sm:text-3xl"
              >
                {summary.allDone
                  ? tr(
                      'You reached the end of the 14-day path',
                      'আপনি ১৪ দিনের পথটি সম্পন্ন করেছেন',
                    )
                  : tr(
                      `${summary.completedCount} of ${TOTAL_SKILL_DAYS} days completed so far`,
                      `এখন পর্যন্ত ${toBnNum(TOTAL_SKILL_DAYS)} দিনের মধ্যে ${toBnNum(summary.completedCount)}টি সম্পন্ন`,
                    )}
              </h1>
              <p className="text-sm leading-relaxed text-mist-300">
                {tr(
                  'Revisit any completed day anytime. Self-help skills complement real care — if panic keeps interfering with daily life, consider speaking with a licensed doctor or mental-health professional.',
                  'শেষ করা যেকোনো দিন আপনি যেকোনো সময় আবার দেখতে পারেন। স্ব-সহায়তা দক্ষতা বাস্তব চিকিৎসার পরিপূরক — প্যানিক যদি প্রতিদিনের জীবনে বাধা সৃষ্টি করতে থাকে, তবে একজন নিবন্ধিত চিকিৎসক বা মানসিক স্বাস্থ্য পেশাদারের সঙ্গে কথা বলুন।',
                )}
              </p>
            </div>

            <div className="space-y-3">
              {CALM_SKILLS_DAYS.filter((d) => state.completedDays[String(d.day)]).map(
                (item) => {
                  const prog = state.completedDays[String(item.day)]!;
                  const note = getDayReflection(state, item.day);
                  return (
                    <Card key={item.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-glow-300">
                            {tr(
                              `Day ${item.day}`,
                              `দিন ${toBnNum(item.day)}`,
                            )}
                          </p>
                          <h2
                            lang={bn ? 'bn' : undefined}
                            className={`font-semibold text-mist-50 ${bn ? 'font-bengali' : ''}`}
                          >
                            {bn ? item.title.bn : item.title.en}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => openDay(item.day)}
                          className="inline-flex min-h-11 items-center rounded-full border border-night-700 px-3.5 text-xs font-semibold text-mist-100 hover:bg-night-850"
                        >
                          {tr('Revisit', 'আবার দেখুন')}
                        </button>
                      </div>
                      {note && (
                        <p className="mt-2 rounded-xl border border-night-700/70 bg-night-950/60 px-3 py-2 text-xs leading-relaxed text-mist-300 wrap-anywhere">
                          {note}
                        </p>
                      )}
                      {prog.redoCount > 0 && (
                        <p className="mt-2 text-xs text-mist-500">
                          {tr(
                            `Completed ${prog.redoCount + 1} times`,
                            `${toBnNum(prog.redoCount + 1)} বার সম্পন্ন করেছেন`,
                          )}
                        </p>
                      )}
                    </Card>
                  );
                },
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <PrimaryButton
                className="!w-auto"
                onClick={() => setView('overview')}
              >
                {tr('Back to all 14 days', 'সব ১৪ দিনে ফিরুন')}
              </PrimaryButton>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
