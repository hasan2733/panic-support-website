/**
 * Episode Tracker — a structured panic log, not a symptom-checking loop.
 * Records: counter, symptoms, context, what happened afterwards, whether it
 * was actually a panic attack on reflection, and time taken to feel normal.
 * Reviewing these entries is how you notice the feared catastrophe
 * rarely happens — a core CBT insight.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { preferredScrollBehavior } from '../lib/scroll';
import { useCollection } from '../hooks/useCollection';
import { useLanguage } from '../i18n/LanguageContext';
import {
  addItem,
  deleteItem,
  getUserDoc,
  replaceUserDoc,
  setUserDoc,
  updateItem,
} from '../lib/db';
import type { EpisodeClassification, EpisodeReflection } from '../types';
import EpisodeReflectionFlow from './EpisodeReflectionFlow';
import {
  ACTION_OPTIONS,
  THOUGHT_OPTIONS,
  TRIGGER_OPTIONS,
  optionLabel,
  reflectionReasonLabel,
  sanitizeReflection,
} from '../lib/episodeReflection';
import type { DailyCheckIn } from '../lib/checkin';
import { localDateKey } from '../lib/checkin';
import {
  checkinEpisodeId,
  dedupeEpisodes,
  derivedDaySummary,
  episodeLocalDate,
  isPanicEpisode,
  linkedEpisodeForDate,
  localTimezone,
  panicEpisodes,
  planMigration,
  type CanonicalEpisode,
  type EpisodeWithId,
} from '../lib/canonicalData';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  LoadErrorNotice,
  PageHeader,
  PrimaryButton,
  CrisisTextBanner,
  SafetyNote,
  Screen,
  SectionTitle,
  confirmDialog,
  fmtDateTime,
} from './ui';
import { IconChart } from './icons';
import { PANIC_SYMPTOMS } from '../data/symptoms';
import { episodePatterns } from '../report/episodePatterns';
import { EpisodePatternPanel } from '../report/EpisodePatternPanel';

// The shared list plus the episode-only symptoms, which stay on this screen alone.
const SYMPTOMS = [
  ...PANIC_SYMPTOMS,
  'Fear of dying',
  'Fear of losing control',
  'Numbness or tingling',
];

// Bangla display labels for the symptoms above. The stored value stays the
// English wording, so saved episodes, check-in links and reports keep one
// canonical form; only the label on screen changes with the language.
const SYMPTOM_BN: Record<string, string> = {
  'Racing or pounding heart': 'বুক ধড়ফড় করা',
  'Shortness of breath': 'শ্বাসকষ্ট',
  'Dizziness or lightheadedness': 'মাথা ঘোরা বা হালকা লাগা',
  'Chest tightness or pain': 'বুকে চাপ বা ব্যথা',
  'Sweating or chills': 'ঘাম বা কাঁপুনি',
  'Trembling or shaking': 'কাঁপা বা থরথর করা',
  'Nausea or stomach upset': 'বমি ভাব বা পেটের অস্বস্তি',
  'Fear of dying': 'মরে যাওয়ার ভয়',
  'Fear of losing control': 'নিয়ন্ত্রণ হারানোর ভয়',
  'Numbness or tingling': 'অসাড়তা বা ঝিনঝিন',
};

const CLASSIFICATIONS: {
  id: EpisodeClassification;
  label: [string, string];
  hint: [string, string];
}[] = [
  {
    id: 'yes',
    label: ['Yes, it was panic', 'হ্যাঁ, এটি প্যানিক ছিল'],
    hint: [
      'The fear peaked and passed; nothing catastrophic happened.',
      'ভয়টি চরমে উঠে কেটে গেছে; ভয়াবহ কিছু ঘটেনি।',
    ],
  },
  {
    id: 'no',
    label: ['No, something else', 'না, অন্য কিছু'],
    hint: [
      'On reflection it seems it was not a panic attack.',
      'ভেবে দেখলে মনে হয় এটি প্যানিক অ্যাটাক ছিল না।',
    ],
  },
  {
    id: 'unsure',
    label: ['Not sure', 'নিশ্চিত নই'],
    hint: [
      'That is okay — uncertainty is allowed.',
      'ঠিক আছে — অনিশ্চয়তা থাকতেই পারে।',
    ],
  },
];

export default function EpisodeTracker() {
  const { user } = useAuth();
  const { t, tr, language } = useLanguage();
  const symptomLabel = (symptom: string) =>
    tr(symptom, SYMPTOM_BN[symptom] ?? symptom);
  const uid = user?.uid ?? null;
  const {
    items: rawItems,
    loading,
    error: loadError,
  } = useCollection<EpisodeWithId>(uid, 'episodes');
  const { items: checkins, loading: checkinsLoading } =
    useCollection<DailyCheckIn>(uid, 'dailyCheckins');
  const { items: sleepLogs, loading: sleepLoading } = useCollection<
    import('../lib/canonicalData').SleepLogWithId
  >(uid, 'sleepLogs');
  const { items: moodLogs, loading: moodLoading } = useCollection<
    import('../lib/canonicalData').MoodLogWithId
  >(uid, 'moodLogs');
  // Canonical list: duplicates/linkage collapse; only classification
  // 'yes' ever counts as panic (see lib/canonicalData).
  const items = dedupeEpisodes(rawItems);
  const panicItems = panicEpisodes(rawItems);
  const notPanicCount = items.length - panicItems.length;
  const todayKey = localDateKey();
  const todaySummary = derivedDaySummary(
    rawItems,
    todayKey,
    checkins.find((c) => c.date === todayKey),
  );
  const todayLinked = linkedEpisodeForDate(rawItems, todayKey);
  // Idempotent migration: check-in panic/sleep/mood recorded before
  // canonical linking get their deterministic records, so the
  // tracker shows them even if Daily Check-in was never opened.
  const migrationDone = useRef(false);
  useEffect(() => {
    if (
      !uid ||
      loading ||
      checkinsLoading ||
      sleepLoading ||
      moodLoading ||
      migrationDone.current
    )
      return;
    migrationDone.current = true;
    const validCheckins = checkins.filter(
      (c) => typeof c.date === 'string' && typeof c.sleepHours === 'number',
    );
    if (validCheckins.length === 0) return;
    void (async () => {
      // Delete tombstones first (like DailyCheckIn): without them,
      // opening the tracker recreates an episode/check-in the user
      // deleted when the check-in copy is stale.
      let deletedCheckinDates: Record<string, number> = {};
      let deletedEpisodeIds: Record<string, number> = {};
      let wipedAt = 0;
      try {
        const [dc, de, dt] = await Promise.all([
          getUserDoc<{ dates?: Record<string, number> }>(
            uid,
            'settings',
            'deletedCheckins',
          ),
          getUserDoc<{ ids?: Record<string, number> }>(
            uid,
            'settings',
            'deletedEpisodes',
          ),
          getUserDoc<{ wipedAt?: number }>(uid, 'settings', 'dataTombstones'),
        ]);
        deletedCheckinDates = dc?.dates ?? {};
        deletedEpisodeIds = de?.ids ?? {};
        if (typeof dt?.wipedAt === 'number') wipedAt = dt.wipedAt;
      } catch {
        /* tombstones best-effort; deterministic ids still dedupe */
      }
      const writes = planMigration({
        checkins: validCheckins,
        episodes: rawItems,
        sleepLogs,
        moodLogs,
        deletedCheckinDates,
        deletedEpisodeIds,
        wipedAt,
        now: Date.now(),
      });
      for (const w of writes) {
        try {
          if (w.collection === 'dailyCheckins') {
            await setUserDoc(uid, w.collection, w.id, w.data);
          } else {
            await replaceUserDoc(uid, w.collection, w.id, w.data);
          }
        } catch {
          /* deterministic ids: Daily Check-in migration/queue retries */
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, loading, checkinsLoading, sleepLoading, moodLoading]);

  // The hook returns documents oldest-first; show history newest-first
  // without mutating the hook's array. The id tie-breaker keeps the order stable.
  const newestFirst = [...items].sort(
    (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );

  const [showForm, setShowForm] = useState(false);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [intensity, setIntensity] = useState(7);
  const [context, setContext] = useState('');
  const [afterwards, setAfterwards] = useState('');
  const [classification, setClassification] =
    useState<EpisodeClassification>('unsure');
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | EpisodeClassification>('all');
  const [patternPeriod, setPatternPeriod] = useState<'week' | 'month'>('week');
  const [reflection, setReflection] = useState<EpisodeReflection | null>(null);
  const [showReflection, setShowReflection] = useState(false);

  const toggleSymptom = (s: string) => {
    setError(null);
    setSymptoms((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
    );
  };

  const query = search.trim().toLowerCase();
  const visible = newestFirst.filter(
    (e) =>
      (filter === 'all' || e.classification === filter) &&
      (!query ||
        (e.context ?? '').toLowerCase().includes(query) ||
        (e.afterwards ?? '').toLowerCase().includes(query)),
  );

  const reset = () => {
    setSymptoms([]);
    setIntensity(7);
    setContext('');
    setAfterwards('');
    setClassification('unsure');
    setMinutes('');
    setError(null);
    setWriteError(null);
    setShowForm(false);
    setEditingId(null);
    setReflection(null);
    setShowReflection(false);
  };

  const startEdit = (e: EpisodeWithId) => {
    setSymptoms(e.symptoms);
    setIntensity(e.intensity);
    setContext(e.context);
    setAfterwards(e.afterwards);
    setClassification(e.classification);
    setMinutes(e.minutesToNormal === null ? '' : String(e.minutesToNormal));
    setReflection(sanitizeReflection(e.reflection) ?? null);
    setShowReflection(false);
    setError(null);
    setWriteError(null);
    setEditingId(e.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
  };

  const save = async () => {
    if (!uid) return;
    if (symptoms.length === 0 && context.trim() === '' && !reflection) {
      setError(
        tr(
          'Please select at least one symptom or enter a brief context before saving.',
          'সংরক্ষণের আগে অন্তত একটি উপসর্গ বেছে নিন অথবা ছোট করে পরিস্থিতি লিখুন।',
        ),
      );
      return;
    }
    const mins = minutes.trim() === '' ? null : Number(minutes);
    if (mins !== null && (!Number.isInteger(mins) || mins < 0 || mins > 1440)) {
      setError(
        tr(
          'Minutes until you felt normal must be a whole number from 0 to 1440.',
          'স্বাভাবিক বোধ করতে লাগা মিনিট 0 থেকে 1440-এর মধ্যে পূর্ণ সংখ্যা হতে হবে।',
        ),
      );
      return;
    }
    setError(null);
    setBusy(true);
    setWriteError(null);
    try {
      const now = Date.now();
      const editing = editingId
        ? items.find((e) => e.id === editingId)
        : undefined;
      const data: CanonicalEpisode = {
        symptoms,
        intensity,
        context: context.trim(),
        afterwards: afterwards.trim(),
        classification,
        minutesToNormal: mins,
        ...(reflection ? { reflection } : {}),
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
        source: editing?.source ?? 'tracker',
        localDate: editing ? episodeLocalDate(editing) : todayKey,
        timezone: localTimezone(),
        ...(editing?.linkedCheckinDate
          ? {
              linkedCheckinDate: editing.linkedCheckinDate,
              checkinPanic: {
                ...(editing.checkinPanic ?? {
                  hadEpisode: true,
                  caffeine: '' as const,
                  place: '',
                  sensation: '',
                  fearedThought: '',
                  beliefPeak: null,
                  beliefAfter: null,
                  avoidance: '',
                  whatHelped: '',
                }),
                hadEpisode: classification === 'yes',
                place: context.trim(),
                sensation: symptoms.join(', '),
                // Preserve the check-in's own "what helped" answer:
                // `afterwards` is what happened next, not a coping
                // tool, and must never overwrite it.
                intensity,
                minutesToNormal: mins,
              },
            }
          : {}),
      };
      if (editingId) {
        await updateItem(uid, 'episodes', editingId, data);
        // Reclassifying a check-in-linked episode to not-panic also
        // clears the panic claim in that day's check-in, so the two
        // never disagree.
        if (
          editing?.linkedCheckinDate &&
          classification !== 'yes' &&
          checkins.some((c) => c.date === editing.linkedCheckinDate)
        ) {
          await setUserDoc(uid, 'dailyCheckins', editing.linkedCheckinDate, {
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
            updatedAt: now,
          });
        }
      } else {
        // Same attack already recorded in today's check-in: link
        // this manual record to it and remove the deterministic
        // checkin_{today} duplicate instead of double-counting
        // (P1-1). A second distinct attack (a manual episode is
        // already linked) stays unlinked.
        const todayCheckin = checkins.find((c) => c.date === todayKey);
        const linked = linkedEpisodeForDate(rawItems, todayKey);
        const linkToCheckin =
          classification === 'yes' &&
          Boolean(todayCheckin?.panic?.hadEpisode) &&
          (!linked ||
            linked.id === checkinEpisodeId(todayKey) ||
            linked.source === 'checkin');
        if (linkToCheckin && todayCheckin) {
          await addItem(uid, 'episodes', {
            ...data,
            linkedCheckinDate: todayKey,
            checkinPanic: { ...todayCheckin.panic, hadEpisode: true },
          });
          if (linked) {
            try {
              await deleteItem(uid, 'episodes', linked.id);
            } catch {
              /* dedupe shadows the duplicate until cleanup retries */
            }
          }
        } else {
          await addItem(uid, 'episodes', data);
        }
      }
      reset();
    } catch {
      setWriteError(
        tr(
          "Couldn't save this episode. Your entry is still here — please try again.",
          'এই এপিসোডটি সংরক্ষণ করা যায়নি। আপনার লেখা এখানেই আছে — আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (
      !uid ||
      !(await confirmDialog(
        tr('Delete this episode record?', 'এই এপিসোডের রেকর্ড মুছে ফেলবেন?'),
      ))
    )
      return;
    setWriteError(null);
    try {
      const episode = items.find((e) => e.id === id);
      await deleteItem(uid, 'episodes', id);
      // Hidden duplicate: a checkin_{date} doc shadowed behind this
      // manual linked record must go too, or the deleted panic
      // resurfaces as the day's linked episode.
      const linkedDate =
        episode?.linkedCheckinDate ??
        (id.startsWith('checkin_') ? id.slice('checkin_'.length) : null);
      if (linkedDate) {
        for (const dup of rawItems.filter(
          (e) =>
            e.id !== id &&
            (e.id === checkinEpisodeId(linkedDate) ||
              (e.linkedCheckinDate === linkedDate && e.source === 'checkin')),
        )) {
          try {
            await deleteItem(uid, 'episodes', dup.id);
          } catch {
            /* tombstone below still guards migration */
          }
        }
      }
      if (episode?.linkedCheckinDate || id.startsWith('checkin_')) {
        const date = episode?.linkedCheckinDate ?? id.slice('checkin_'.length);
        const now = Date.now();
        // Tombstone so migration does not recreate it from a stale
        // check-in, and clear the check-in's panic claim if present.
        try {
          const existing = await getUserDoc<{
            ids?: Record<string, number>;
          }>(uid, 'settings', 'deletedEpisodes').catch(() => null);
          await replaceUserDoc(uid, 'settings', 'deletedEpisodes', {
            ids: {
              ...(existing?.ids ?? {}),
              [checkinEpisodeId(date)]: now,
            },
            updatedAt: now,
          });
        } catch {
          /* delete already succeeded */
        }
        if (checkins.some((c) => c.date === date)) {
          try {
            await setUserDoc(uid, 'dailyCheckins', date, {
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
              updatedAt: now,
            });
          } catch {
            /* derived summary already reflects the delete */
          }
        }
      }
    } catch {
      setWriteError(
        tr(
          "Couldn't delete this episode. Please try again.",
          'এই এপিসোডটি মুছে ফেলা যায়নি। আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const badge = (e: EpisodeWithId) => {
    const map: Record<EpisodeClassification, string> = {
      yes: 'bg-glow-500/15 text-glow-300 border-glow-500/40',
      no: 'bg-night-700 text-mist-300 border-night-600',
      unsure: 'bg-warm-300/10 text-warm-300 border-warm-300/30',
    };
    const label: Record<EpisodeClassification, string> = {
      yes: tr('Was panic', 'প্যানিক ছিল'),
      no: tr('Not panic', 'প্যানিক ছিল না'),
      unsure: tr('Unsure', 'নিশ্চিত নই'),
    };
    return (
      <span
        className={`text-xs font-medium rounded-full px-2.5 py-1 border ${map[e.classification]}`}
      >
        {label[e.classification]}
      </span>
    );
  };

  return (
    <Screen>
      <PageHeader
        kicker={tr('Patterns', 'ধাঁচ')}
        title={tr('Episode tracker', 'এপিসোড ট্র্যাকার')}
        sub={tr(
          'A calm record — not a symptom check. Patterns here build confidence.',
          'একটি শান্ত রেকর্ড — উপসর্গ যাচাই নয়। এখানকার ধাঁচ আত্মবিশ্বাস বাড়ায়।',
        )}
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
        <div className="lg:sticky lg:top-6">
          {items.length > 0 &&
            (() => {
              // Local calendar window ending today, matching
              // dashboard/report bucketing. Patterns are descriptive
              // only, with denominators + uncertainty (episodePatterns).
              const days = patternPeriod === 'week' ? 7 : 30;
              const noon = new Date();
              noon.setHours(12, 0, 0, 0);
              const startDate = new Date(noon);
              startDate.setDate(noon.getDate() - (days - 1));
              const prevStart = new Date(noon);
              prevStart.setDate(noon.getDate() - 13);
              const prevEnd = new Date(noon);
              prevEnd.setDate(noon.getDate() - 7);
              const prev7 = panicItems.filter((e) => {
                const d = episodeLocalDate(e);
                return (
                  d >= localDateKey(prevStart) && d <= localDateKey(prevEnd)
                );
              }).length;
              const patterns = episodePatterns(
                items.map((e) => ({
                  date: episodeLocalDate(e),
                  // Check-in-derived rows carry the check-in's
                  // creation time, not the episode's — hour unknown.
                  hour:
                    e.source === 'checkin'
                      ? null
                      : new Date(e.createdAt).getHours(),
                  classification: e.classification,
                  intensity: e.intensity,
                  minutesToNormal: e.minutesToNormal,
                  context: e.context,
                  symptoms: e.symptoms,
                  whatHelped: e.checkinPanic?.whatHelped,
                })),
                {
                  start: localDateKey(startDate),
                  end: todayKey,
                  loggedDates: [
                    ...checkins.map((c) => c.date),
                    ...items.map((e) => episodeLocalDate(e)),
                  ],
                },
              );
              return (
                <Card className="mb-5">
                  <h3 className="font-display text-lg text-mist-50 mb-2">
                    {tr('Your recent pattern', 'আপনার সাম্প্রতিক ধাঁচ')}
                  </h3>
                  <div
                    className="flex flex-wrap gap-2 mb-3"
                    role="group"
                    aria-label={tr('Pattern period', 'ধাঁচের সময়কাল')}
                  >
                    {(['week', 'month'] as const).map((per) => (
                      <button
                        key={per}
                        onClick={() => setPatternPeriod(per)}
                        aria-pressed={patternPeriod === per}
                        className={`min-h-11 rounded-full border px-4 text-xs ${patternPeriod === per ? 'border-glow-500/50 bg-glow-500/15 text-glow-300' : 'border-night-700/60 text-mist-300'}`}
                      >
                        {per === 'week'
                          ? tr('Last 7 days', 'গত 7 দিন')
                          : tr('Last 30 days', 'গত 30 দিন')}
                      </button>
                    ))}
                  </div>
                  <div className="text-mist-300">
                    <EpisodePatternPanel
                      patterns={patterns}
                      lang={language}
                      period={patternPeriod}
                      symptomLabel={symptomLabel}
                    />
                  </div>
                  {patternPeriod === 'week' && (
                    <p className="mt-2 text-xs text-mist-600 leading-relaxed">
                      {tr(
                        `Previous 7 days: ${prev7} panic episode${prev7 === 1 ? '' : 's'} logged.`,
                        `তার আগের 7 দিনে: ${prev7}টি প্যানিক এপিসোড লগ হয়েছে।`,
                      )}
                    </p>
                  )}
                </Card>
              );
            })()}

          <Card className="mb-5 border-glow-400/20">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-display text-4xl font-semibold tabular-nums text-glow-300">
                  {panicItems.length}
                </div>
                <div className="mt-1 text-sm font-medium text-mist-300">
                  {t('episodes.panicLogged')}
                </div>
              </div>
              {notPanicCount > 0 && (
                <span className="rounded-full border border-night-700 bg-night-900/70 px-3 py-1.5 text-xs leading-snug text-mist-300">
                  {t('episodes.notCounted', { n: notPanicCount })}
                </span>
              )}
            </div>
            <p className="mt-3 border-t border-night-700/60 pt-3 text-xs leading-relaxed text-mist-500">
              {tr(
                'Each logged episode is evidence you got through it.',
                'লগ করা প্রতিটি এপিসোডই প্রমাণ যে আপনি তা পেরিয়ে এসেছেন।',
              )}
            </p>
          </Card>

          {(todaySummary.panicCount > 0 || todaySummary.notPanicCount > 0) && (
            <Card className="mb-5">
              <p className="text-sm text-mist-300 leading-relaxed">
                {t('episodes.todaySummary', { panic: todaySummary.panicCount })}
              </p>
              {todayLinked && isPanicEpisode(todayLinked) && (
                <p className="mt-2 text-xs text-mist-500 leading-relaxed">
                  {t('episodes.checkinAlready')}
                </p>
              )}
            </Card>
          )}

          {!showForm ? (
            <PrimaryButton onClick={() => setShowForm(true)} className="mb-5">
              {tr('Log an episode', 'একটি এপিসোড লগ করুন')}
            </PrimaryButton>
          ) : (
            <Card className="mb-5">
              <h3 className="font-display text-lg text-mist-50 mb-4">
                {editingId
                  ? tr('Edit episode', 'এপিসোড সম্পাদনা করুন')
                  : tr('Log an episode', 'একটি এপিসোড লগ করুন')}
              </h3>

              <Field
                label={tr(
                  'What did you feel? (tick all that apply)',
                  'আপনি কী অনুভব করেছিলেন? (যা যা মেলে সব টিক দিন)',
                )}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {SYMPTOMS.map((s) => (
                    <label
                      key={s}
                      className="flex items-center gap-2.5 text-sm text-mist-300 cursor-pointer py-1"
                    >
                      <input
                        type="checkbox"
                        checked={symptoms.includes(s)}
                        onChange={() => toggleSymptom(s)}
                      />
                      {symptomLabel(s)}
                    </label>
                  ))}
                </div>
              </Field>

              <Field
                label={tr(
                  `Intensity: ${intensity}/10`,
                  `তীব্রতা: ${intensity}/10`,
                )}
              >
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={intensity}
                  onChange={(e) => setIntensity(Number(e.target.value))}
                />
              </Field>

              <Field
                label={tr('Context', 'পরিস্থিতি')}
                hint={tr(
                  'Where were you? What was happening?',
                  'আপনি কোথায় ছিলেন? কী ঘটছিল?',
                )}
              >
                <textarea
                  rows={2}
                  value={context}
                  onChange={(e) => {
                    setError(null);
                    setContext(e.target.value);
                  }}
                  placeholder={tr(
                    'e.g. On the bus, on the way to work…',
                    'যেমন বাসে, কাজে যাওয়ার পথে…',
                  )}
                />
              </Field>

              <Field
                label={tr('What happened afterwards?', 'এরপর কী হলো?')}
                hint={tr(
                  'What did you do? What was the actual outcome?',
                  'আপনি কী করলেন? আসলে কী ঘটল?',
                )}
              >
                <textarea
                  rows={3}
                  value={afterwards}
                  onChange={(e) => setAfterwards(e.target.value)}
                  placeholder={tr(
                    'e.g. I sat down, breathed slowly, and it faded after a few minutes. Nothing bad happened.',
                    'যেমন আমি বসে পড়লাম, ধীরে শ্বাস নিলাম, কয়েক মিনিটে তা কমে গেল। খারাপ কিছু ঘটেনি।',
                  )}
                />
              </Field>

              <CrisisTextBanner text={[context, afterwards]} />

              {showReflection ? (
                <EpisodeReflectionFlow
                  symptoms={symptoms}
                  symptomOptions={SYMPTOMS}
                  symptomLabel={symptomLabel}
                  context={context}
                  afterwards={afterwards}
                  initial={reflection ?? undefined}
                  onCancel={() => setShowReflection(false)}
                  onComplete={(outcome) => {
                    setReflection(outcome.reflection);
                    setSymptoms(outcome.symptoms);
                    if (outcome.context) setContext(outcome.context);
                    if (outcome.afterwards) setAfterwards(outcome.afterwards);
                    setClassification(outcome.suggestedClassification);
                    setShowReflection(false);
                    setError(null);
                  }}
                />
              ) : reflection ? (
                <div className="mb-5 rounded-panel border border-glow-400/25 bg-night-900/40 p-4">
                  <p className="text-sm font-medium text-mist-100">
                    {reflection.result === 'panic-like'
                      ? tr(
                          'Reflection: sounds consistent with a panic-like episode',
                          'প্রতিফলন: প্যানিকের মতো এপিসোডের সাথে মেলে',
                        )
                      : reflection.result === 'medical-first'
                        ? tr(
                            'Reflection: medical checking first',
                            'প্রতিফলন: আগে চিকিৎসা পরীক্ষা',
                          )
                        : tr(
                            'Reflection: still unclear — that is okay',
                            'প্রতিফলন: এখনও স্পষ্ট নয় — সেটি ঠিক আছে',
                          )}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-mist-500">
                    {tr(
                      'Not a diagnosis. You choose the final label below.',
                      'রোগ নির্ণয় নয়। চূড়ান্ত লেবেল নিচে আপনিই বেছে নিন।',
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReflection(true)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-glow-300"
                    >
                      {tr('Redo the check', 'যাচাই আবার করুন')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReflection(null)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                    >
                      {tr('Remove reflection', 'প্রতিফলন সরিয়ে ফেলুন')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowReflection(true)}
                  className="mb-5 flex min-h-12 w-full items-center justify-between gap-3 rounded-panel border border-glow-400/30 bg-glow-500/10 px-4 py-3 text-left"
                >
                  <span>
                    <span className="block text-sm font-medium text-mist-100">
                      {tr(
                        'Not sure if it was panic?',
                        'নিশ্চিত নন এটি প্যানিক ছিল কিনা?',
                      )}
                    </span>
                    <span className="block text-xs leading-relaxed text-mist-500">
                      {tr(
                        'One-minute check: what you felt, thought, and what actually happened.',
                        'এক মিনিটের যাচাই: কী অনুভব করেছিলেন, কী ভাবছিলেন, আর আসলে কী ঘটল।',
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-glow-300">
                    {tr('Start', 'শুরু করুন')}
                  </span>
                </button>
              )}

              <Field
                label={tr(
                  'On reflection — was it actually a panic attack?',
                  'ভেবে দেখলে — এটি কি আসলেই প্যানিক অ্যাটাক ছিল?',
                )}
              >
                <div className="space-y-2">
                  {CLASSIFICATIONS.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-start gap-2.5 text-sm cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="classification"
                        checked={classification === c.id}
                        onChange={() => setClassification(c.id)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="text-mist-100 font-medium">
                          {tr(c.label[0], c.label[1])}
                        </span>
                        <span className="text-mist-600 block text-xs">
                          {tr(c.hint[0], c.hint[1])}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </Field>

              <Field
                label={tr(
                  'Minutes until you felt normal again',
                  'আবার স্বাভাবিক বোধ করতে কত মিনিট লাগল',
                )}
                hint={tr(
                  'A rough estimate is fine. Leave blank if unsure.',
                  'মোটামুটি হিসাবই চলবে। নিশ্চিত না হলে খালি রাখুন।',
                )}
              >
                <input
                  type="number"
                  min={0}
                  max={1440}
                  step={1}
                  value={minutes}
                  onChange={(e) => {
                    setError(null);
                    setMinutes(e.target.value);
                  }}
                  placeholder={tr('e.g. 15', 'যেমন 15')}
                  inputMode="numeric"
                  enterKeyHint="done"
                />
              </Field>

              {error && (
                <p role="alert" className="text-xs text-rosesoft-300 mb-2">
                  {error}
                </p>
              )}

              <div className="flex gap-2 mt-2">
                <GhostButton onClick={reset}>
                  {tr('Cancel', 'বাতিল করুন')}
                </GhostButton>
                <PrimaryButton onClick={save} disabled={busy}>
                  {busy
                    ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
                    : editingId
                      ? tr('Save changes', 'পরিবর্তন সংরক্ষণ করুন')
                      : tr('Save episode', 'এপিসোড সংরক্ষণ করুন')}
                </PrimaryButton>
              </div>
            </Card>
          )}

          {writeError && (
            <p role="alert" className="text-xs text-rosesoft-300 mb-5">
              {writeError}
            </p>
          )}
        </div>

        <div>
          <LoadErrorNotice message={loadError} />
          <SectionTitle>{tr('History', 'ইতিহাস')}</SectionTitle>
          {items.length > 0 && (
            <>
              <Field label={tr('Search episodes', 'এপিসোড খুঁজুন')}>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr(
                    'Search context or afterwards…',
                    'পরিস্থিতি বা এরপরের ঘটনা খুঁজুন…',
                  )}
                  enterKeyHint="search"
                />
              </Field>
              <div
                className="flex flex-wrap gap-2 mb-4"
                role="group"
                aria-label={tr('Filter by classification', 'শ্রেণি অনুযায়ী ছাঁকুন')}
              >
                {(['all', 'yes', 'no', 'unsure'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    aria-pressed={filter === f}
                    className={`min-h-11 rounded-full border px-4 text-xs ${filter === f ? 'border-glow-500/50 bg-glow-500/15 text-glow-300' : 'border-night-700/60 text-mist-300'}`}
                  >
                    {f === 'all'
                      ? tr('All', 'সব')
                      : f === 'yes'
                        ? tr('Was panic', 'প্যানিক ছিল')
                        : f === 'no'
                          ? tr('Not panic', 'প্যানিক ছিল না')
                          : tr('Unsure', 'নিশ্চিত নই')}
                  </button>
                ))}
              </div>
            </>
          )}
          {loading ? (
            <p className="text-mist-600 text-sm">
              {tr('Loading…', 'লোড হচ্ছে…')}
            </p>
          ) : items.length === 0 && !loadError ? (
            <Card>
              <EmptyState
                icon={<IconChart className="w-5 h-5" />}
                title={t('empty.episodesTitle')}
                body={t('empty.episodesBody')}
                action={
                  showForm ? undefined : (
                    <PrimaryButton
                      onClick={() => setShowForm(true)}
                      className="min-h-11"
                    >
                      {t('empty.episodesCta')}
                    </PrimaryButton>
                  )
                }
              />
            </Card>
          ) : visible.length === 0 ? (
            <Card>
              <EmptyState
                icon={<IconChart className="w-5 h-5" />}
                title={tr('No matching episodes', 'মিলে যাওয়া এপিসোড নেই')}
                body={tr(
                  'Try a different search or filter to see other entries.',
                  'অন্য লেখা দেখতে ভিন্ন খোঁজ বা ছাঁকনি চেষ্টা করুন।',
                )}
                action={
                  <GhostButton
                    onClick={() => {
                      setSearch('');
                      setFilter('all');
                    }}
                  >
                    {tr('Clear search and filter', 'খোঁজ ও ছাঁকনি মুছে ফেলুন')}
                  </GhostButton>
                }
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {visible.map((e) => {
                const intensityPct = Math.max(
                  0,
                  Math.min(100, Math.round(e.intensity * 10)),
                );
                return (
                <Card key={e.id}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-mist-400">
                      {fmtDateTime(e.createdAt)}
                    </p>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {(e.source === 'checkin' || e.linkedCheckinDate) && (
                        <span className="rounded-full border border-night-600 bg-night-700 px-2.5 py-1 text-xs font-medium text-mist-300">
                          {e.source === 'checkin'
                            ? t('episodes.fromCheckin')
                            : t('episodes.linkedCheckin')}
                        </span>
                      )}
                      {badge(e)}
                    </span>
                  </div>

                  <div className="mb-3 rounded-2xl border border-night-700/60 bg-night-950/40 px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-mist-300 tabular-nums">
                        {tr(
                          `Intensity ${e.intensity}/10`,
                          `তীব্রতা ${e.intensity}/10`,
                        )}
                      </span>
                      {e.minutesToNormal !== null && (
                        <span className="text-mist-400 tabular-nums">
                          {tr(
                            `~${e.minutesToNormal} min to settle`,
                            `প্রায় ${e.minutesToNormal} মিনিটে স্বাভাবিক`,
                          )}
                        </span>
                      )}
                    </div>
                    <div
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-night-800"
                    >
                      <div
                        className="h-full rounded-full bg-glow-400/75"
                        style={{ width: `${intensityPct}%` }}
                      />
                    </div>
                  </div>

                  {e.symptoms.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {e.symptoms.map((s) => (
                        <span
                          key={s}
                          className="rounded-full border border-night-700/60 bg-night-900/70 px-2.5 py-1 text-xs text-mist-300"
                        >
                          {symptomLabel(s)}
                        </span>
                      ))}
                    </div>
                  )}

                  {(e.context || e.afterwards) && (
                    <div className="space-y-2 text-sm">
                      {e.context && (
                        <div>
                          <p className="text-xs font-medium text-mist-500">
                            {tr('Context', 'পরিস্থিতি')}
                          </p>
                          <p className="mt-0.5 text-mist-200 wrap-anywhere">
                            {e.context}
                          </p>
                        </div>
                      )}
                      {e.afterwards && (
                        <div>
                          <p className="text-xs font-medium text-mist-500">
                            {tr('Afterwards', 'এরপর')}
                          </p>
                          <p className="mt-0.5 text-mist-200 wrap-anywhere">
                            {e.afterwards}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                  {(() => {
                    const r = sanitizeReflection(e.reflection);
                    if (!r) return null;
                    const thoughts = r.thoughts
                      .filter((id) => id !== 'none' && id !== 'unsure')
                      .map((id) => optionLabel(THOUGHT_OPTIONS, id, language));
                    const triggers = r.triggers
                      .filter((id) => id !== 'unsure')
                      .map((id) => optionLabel(TRIGGER_OPTIONS, id, language));
                    const actions = r.actions
                      .filter((id) => id !== 'unsure')
                      .map((id) => optionLabel(ACTION_OPTIONS, id, language));
                    return (
                      <div className="mt-2 rounded-panel border border-night-700/50 bg-night-900/40 p-3 text-sm leading-relaxed text-mist-300">
                        <p className="font-medium text-mist-100">
                          {r.result === 'panic-like'
                            ? tr(
                                'Reflection: panic-like',
                                'প্রতিফলন: প্যানিকের মতো',
                              )
                            : r.result === 'medical-first'
                              ? tr(
                                  'Reflection: medical checking first',
                                  'প্রতিফলন: আগে চিকিৎসা পরীক্ষা',
                                )
                              : tr('Reflection: unclear', 'প্রতিফলন: স্পষ্ট নয়')}
                        </p>
                        {r.reasons.length > 0 && (
                          <p className="mt-1 text-xs text-mist-500">
                            {r.reasons
                              .map((id) => reflectionReasonLabel(id, language))
                              .join(' ')}
                          </p>
                        )}
                        {triggers.length > 0 && (
                          <p className="mt-1 wrap-anywhere">
                            <span className="text-mist-600">
                              {tr('Before', 'আগে')}:{' '}
                            </span>
                            {triggers.join(' · ')}
                          </p>
                        )}
                        {(thoughts.length > 0 || r.thoughtText) && (
                          <p className="mt-1 wrap-anywhere">
                            <span className="text-mist-600">
                              {tr('You were thinking', 'আপনি ভাবছিলেন')}:{' '}
                            </span>
                            {[...thoughts, r.thoughtText]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {actions.length > 0 && (
                          <p className="mt-1 wrap-anywhere">
                            <span className="text-mist-600">
                              {tr('What you did', 'আপনি যা করেছিলেন')}:{' '}
                            </span>
                            {actions.join(' · ')}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-night-700/60 pt-3">
                    <button
                      type="button"
                      onClick={() => startEdit(e)}
                      className="inline-flex min-h-11 items-center rounded-full border border-night-700 px-4 text-xs font-semibold text-glow-300 hover:bg-night-850"
                    >
                      {tr('Edit', 'সম্পাদনা করুন')}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(e.id)}
                      className="inline-flex min-h-11 items-center rounded-full border border-rosesoft-300/35 px-4 text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/10"
                    >
                      {tr('Delete', 'মুছে ফেলুন')}
                    </button>
                  </div>
                </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <SafetyNote />
    </Screen>
  );
}
