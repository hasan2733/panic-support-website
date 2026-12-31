import { useEffect, useMemo, useState } from 'react';
import type { Episode, MoodLog } from '../types';
import type { DailyCheckIn } from '../lib/checkin';
import {
  canonicalMoodByDate,
  episodeLocalDate,
  moodScoreOf,
  panicEpisodes,
  type EpisodeWithId,
  type MoodLogWithId,
} from '../lib/canonicalData';
import { Card } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import { localeForLanguage } from '../i18n/format';

const TREND_DAYS = 30;
const TREND_WIDTH = 600;
// Compact (#416): 600×180 keeps desktop cards balanced without dominating.
const TREND_HEIGHT = 180;
const MOBILE_TREND_WIDTH = 360;
const MOBILE_TREND_HEIGHT = 200;
const TREND_LEFT = 36;
const TREND_RIGHT = 30;
const TREND_TOP = 10;
const TREND_BOTTOM = 28;
const MIN_PERIOD_RECORDS = 3;

function useIsNarrowChart(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return narrow;
}

type TrendView = 'both' | 'moods' | 'episodes';

/** Local calendar day as YYYY-MM-DD (not UTC, so mornings count correctly). */
function localDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function ProgressTrendChart({
  moods,
  episodes,
  checkins = [],
  loading,
}: {
  moods: (MoodLog & { id?: string })[];
  episodes: (Episode & { id?: string })[];
  /** Check-in mood counts toward the canonical mood per date. */
  checkins?: DailyCheckIn[];
  loading: boolean;
}) {
  const { tr, language } = useLanguage();
  const dateLocale = localeForLanguage(language);
  const [hoveredDay, setHoveredDay] = useState<{
    index: number;
    left: number;
    top: number;
    placement: 'above' | 'below';
  } | null>(null);
  const [view, setView] = useState<TrendView>('both');
  const isNarrow = useIsNarrowChart();
  const chartWidth = isNarrow ? MOBILE_TREND_WIDTH : TREND_WIDTH;
  const chartHeight = isNarrow ? MOBILE_TREND_HEIGHT : TREND_HEIGHT;

  const buckets = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const result: {
      key: string;
      date: Date;
      moods: number;
      moodScoreTotal: number;
      episodes: number;
      episodeIntensityTotal: number;
    }[] = [];

    for (let offset = TREND_DAYS - 1; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      result.push({
        key: localDateKey(date),
        date,
        moods: 0,
        moodScoreTotal: 0,
        episodes: 0,
        episodeIntensityTotal: 0,
      });
    }

    const byKey = new Map(result.map((bucket) => [bucket.key, bucket]));
    // Canonical counts (P1-5): one mood per local date (check-in
    // mood included, newer source wins), panic episodes only
    // (classification 'yes', de-duplicated) bucketed by the local
    // date they belong to — never raw appends by createdAt.
    const moodByDate = canonicalMoodByDate(
      moods.map((m, i) => ({ ...m, id: m.id ?? `trend-mood-${i}` })) as MoodLogWithId[],
    );
    const moodStamp = new Map<string, number>();
    moodByDate.forEach((mood, date) => {
      moodStamp.set(date, mood.updatedAt ?? mood.createdAt);
      const bucket = byKey.get(date);
      if (bucket) {
        bucket.moods += 1;
        bucket.moodScoreTotal += moodScoreOf(mood) / 2;
      }
    });
    for (const checkin of checkins) {
      if (typeof checkin.mood !== 'number') continue;
      const bucket = byKey.get(checkin.date);
      if (!bucket) continue;
      if ((checkin.updatedAt ?? 0) > (moodStamp.get(checkin.date) ?? -1)) {
        if (bucket.moods === 0) bucket.moods = 1;
        bucket.moodScoreTotal = checkin.mood / 2;
      }
    }
    panicEpisodes(
      episodes.map((e, i) => ({
        ...e,
        id: e.id ?? `trend-episode-${i}`,
      })) as EpisodeWithId[],
    ).forEach((episode) => {
      const bucket = byKey.get(episodeLocalDate(episode));
      if (bucket) {
        bucket.episodes += 1;
        bucket.episodeIntensityTotal += episode.intensity;
      }
    });
    return result;
  }, [moods, episodes, checkins]);

  if (loading) {
    return (
      <Card className="mb-4">
        <p className="text-sm text-mist-500">{tr('Loading your 30-day trend…', 'আপনার 30 দিনের ধারা লোড হচ্ছে…')}</p>
      </Card>
    );
  }

  const moodTotal = buckets.reduce((total, bucket) => total + bucket.moods, 0);
  const episodeTotal = buckets.reduce((total, bucket) => total + bucket.episodes, 0);
  const recordedTotal = moodTotal + episodeTotal;
  const showMoods = view !== 'episodes';
  const showEpisodes = view !== 'moods';
  const visibleTotal =
    (showMoods ? moodTotal : 0) + (showEpisodes ? episodeTotal : 0);
  const firstHalf = buckets.slice(0, TREND_DAYS / 2);
  const recentHalf = buckets.slice(TREND_DAYS / 2);
  const sum = (
    period: typeof buckets,
    field: 'moods' | 'moodScoreTotal' | 'episodes' | 'episodeIntensityTotal',
  ) =>
    period.reduce((total, bucket) => total + bucket[field], 0);
  const firstMoodCount = sum(firstHalf, 'moods');
  const recentMoodCount = sum(recentHalf, 'moods');
  const firstMoodAverage =
    firstMoodCount > 0
      ? sum(firstHalf, 'moodScoreTotal') / firstMoodCount
      : null;
  const recentMoodAverage =
    recentMoodCount > 0
      ? sum(recentHalf, 'moodScoreTotal') / recentMoodCount
      : null;
  const previousFifteenDays = firstHalf;
  const latestFifteenDays = recentHalf;
  const previousFifteenEpisodeCount = sum(previousFifteenDays, 'episodes');
  const latestFifteenEpisodeCount = sum(latestFifteenDays, 'episodes');
  const previousFifteenAverageIntensity =
    previousFifteenEpisodeCount > 0
      ? sum(previousFifteenDays, 'episodeIntensityTotal') / previousFifteenEpisodeCount
      : null;
  const latestFifteenAverageIntensity =
    latestFifteenEpisodeCount > 0
      ? sum(latestFifteenDays, 'episodeIntensityTotal') / latestFifteenEpisodeCount
      : null;
  const episodeChange = latestFifteenEpisodeCount - previousFifteenEpisodeCount;
  const episodePercentChange =
    previousFifteenEpisodeCount > 0
      ? Math.round((episodeChange / previousFifteenEpisodeCount) * 100)
      : null;
  const episodeComparisonReady =
    previousFifteenEpisodeCount >= MIN_PERIOD_RECORDS &&
    latestFifteenEpisodeCount >= MIN_PERIOD_RECORDS;
  const moodComparisonReady =
    firstMoodCount >= MIN_PERIOD_RECORDS &&
    recentMoodCount >= MIN_PERIOD_RECORDS &&
    firstMoodAverage !== null &&
    recentMoodAverage !== null;
  const moodChange = moodComparisonReady
    ? recentMoodAverage - firstMoodAverage
    : null;
  const progressValue = recentMoodAverage ?? 1;
  const progressLabel = tr(
    'Average self-reported mood indicator, from low to calm',
    'নিজে জানানো মেজাজের গড় নির্দেশক, মন খারাপ থেকে শান্ত পর্যন্ত',
  );
  const progressColor =
    moodChange === null || moodChange >= 0 ? 'bg-glow-400' : 'bg-rosesoft-300';
  const episodeProgressColor =
    previousFifteenAverageIntensity === null || latestFifteenAverageIntensity === null
      ? 'bg-glow-400'
      : latestFifteenAverageIntensity <= previousFifteenAverageIntensity
        ? 'bg-glow-400'
        : 'bg-rosesoft-300';
  const episodeProgressValue =
    !episodeComparisonReady || latestFifteenAverageIntensity === null
      ? null
      : ((10 - latestFifteenAverageIntensity) / 9) * 100;

  const plotWidth = chartWidth - TREND_LEFT - TREND_RIGHT;
  const plotHeight = chartHeight - TREND_TOP - TREND_BOTTOM;
  const chartBottom = chartHeight - TREND_BOTTOM;
  // Mood line plots the actual self-reported score (1 low … 5 calm),
  // not the 0/1 check-in count — a missing day is a gap, never a drop
  // to zero. Episode bars keep their own count scale (right axis in
  // the combined view, left axis when episodes are shown alone).
  const maxEpisodes = Math.max(1, ...buckets.map((b) => b.episodes));
  const yTickStep = Math.max(1, Math.ceil(maxEpisodes / 4));
  const episodeTicks = Array.from(
    { length: Math.floor(maxEpisodes / yTickStep) + 1 },
    (_, index) => index * yTickStep,
  );
  if (episodeTicks[episodeTicks.length - 1] !== maxEpisodes) episodeTicks.push(maxEpisodes);
  episodeTicks.sort((a, b) => b - a);
  const moodTicks = [5, 4, 3, 2, 1];
  const yTicks = showMoods ? moodTicks : episodeTicks;
  const x = (index: number) =>
    TREND_LEFT + (index / (TREND_DAYS - 1)) * plotWidth;
  const yMood = (score: number) =>
    TREND_TOP + ((5 - Math.min(5, Math.max(1, score))) / 4) * plotHeight;
  const yEpisode = (value: number) =>
    TREND_TOP + plotHeight - (value / maxEpisodes) * plotHeight;
  const y = (value: number) => (showMoods ? yMood(value) : yEpisode(value));
  const moodScore = (bucket: (typeof buckets)[number]) =>
    bucket.moods > 0 ? bucket.moodScoreTotal / bucket.moods : null;
  type Point = { index: number; px: number; py: number };
  const smoothPath = (points: Point[]) => {
    if (points.length === 1) return `M ${points[0].px} ${points[0].py}`;
    let d = `M ${points[0].px.toFixed(1)} ${points[0].py.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const c1x = p1.px + (p2.px - p0.px) / 6;
      const c1y = p1.py + (p2.py - p0.py) / 6;
      const c2x = p2.px - (p3.px - p1.px) / 6;
      const c2y = p2.py - (p3.py - p1.py) / 6;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.px.toFixed(1)} ${p2.py.toFixed(1)}`;
    }
    return d;
  };
  // Split into segments at missing days so gaps stay honest.
  const moodSegments: Point[][] = [];
  buckets.forEach((bucket, index) => {
    const score = moodScore(bucket);
    if (score === null) return;
    const point = { index, px: x(index), py: yMood(score) };
    const last = moodSegments[moodSegments.length - 1];
    if (last && last[last.length - 1].index === index - 1) last.push(point);
    else moodSegments.push([point]);
  });
  const areaPath = (points: Point[]) => {
    if (points.length < 2) return '';
    const line = smoothPath(points);
    const first = points[0];
    const last = points[points.length - 1];
    return `${line} L ${last.px.toFixed(1)} ${chartBottom.toFixed(1)} L ${first.px.toFixed(1)} ${chartBottom.toFixed(1)} Z`;
  };
  // 7-day trailing average of recorded scores (needs 3+ in window).
  const rollingPoints: Point[] = [];
  buckets.forEach((bucket, index) => {
    const windowScores = buckets
      .slice(Math.max(0, index - 6), index + 1)
      .map(moodScore)
      .filter((v): v is number => v !== null);
    if (windowScores.length >= 3) {
      const avg = windowScores.reduce((a, b) => a + b, 0) / windowScores.length;
      rollingPoints.push({ index, px: x(index), py: yMood(avg) });
    }
    void bucket;
  });
  const recordedDays = buckets.filter((b) => b.moods > 0 || b.episodes > 0).length;
  const latestMood = [...buckets].reverse().find((b) => b.moods > 0);
  const barWidth = Math.max(4, (plotWidth / TREND_DAYS) * 0.52);
  const episodeTrendMessage =
    !episodeComparisonReady
      ? previousFifteenEpisodeCount === 0 && latestFifteenEpisodeCount === 0
        ? tr('Your episode logs have stayed at zero recently.', 'সম্প্রতি আপনার এপিসোডের লগ শূন্যই আছে।')
        : tr('Keep logging episodes to build a clearer picture over time.', 'সময়ের সঙ্গে পরিষ্কার ছবি পেতে এপিসোড লিখতে থাকুন।')
      : episodeChange === 0
        ? tr('Your episode logs have stayed about the same recently.', 'সম্প্রতি আপনার এপিসোডের লগ প্রায় একই আছে।')
        : tr(
            `Episode logs are ${episodeChange < 0 ? 'down' : 'up'} ${Math.abs(episodePercentChange ?? 0)}% recently.`,
            `সম্প্রতি এপিসোডের লগ ${Math.abs(episodePercentChange ?? 0)}% ${episodeChange < 0 ? 'কমেছে' : 'বেড়েছে'}।`,
          );
  const moodTrendMessage = !moodComparisonReady
    ? tr('Keep checking in to build a clearer picture of your mood patterns over time.', 'সময়ের সঙ্গে আপনার মেজাজের ধাঁচের পরিষ্কার ছবি পেতে চেক-ইন করতে থাকুন।')
    : moodChange === 0
      ? tr('Your mood check-ins have stayed about the same recently.', 'সম্প্রতি আপনার মেজাজ চেক-ইন প্রায় একই আছে।')
      : tr(
          `Your recent mood check-ins are trending ${moodChange! > 0 ? 'calmer' : 'lower'}.`,
          `আপনার সাম্প্রতিক মেজাজ চেক-ইন ${moodChange! > 0 ? 'আরও শান্তের' : 'আরও নিচের'} দিকে যাচ্ছে।`,
        );
  const moodPeriodSummary = tr(
    `Previous 15 days: ${firstMoodCount} mood check-ins. Latest 15 days: ${recentMoodCount} mood check-ins. ${moodTrendMessage}`,
    `আগের 15 দিন: ${firstMoodCount}টি মেজাজ চেক-ইন। সর্বশেষ 15 দিন: ${recentMoodCount}টি মেজাজ চেক-ইন। ${moodTrendMessage}`,
  );
  const episodePeriodSummary = tr(
    `Previous 15 days: ${previousFifteenEpisodeCount} episode logs. Latest 15 days: ${latestFifteenEpisodeCount} episode logs. ${episodeTrendMessage}`,
    `আগের 15 দিন: ${previousFifteenEpisodeCount}টি এপিসোড লগ। সর্বশেষ 15 দিন: ${latestFifteenEpisodeCount}টি এপিসোড লগ। ${episodeTrendMessage}`,
  );
  const summary =
    view === 'moods'
      ? tr(
          `In the last 30 days, you recorded ${moodTotal} mood check-in${moodTotal === 1 ? '' : 's'}. ${moodPeriodSummary}`,
          `গত 30 দিনে আপনি ${moodTotal}টি মেজাজ চেক-ইন লিখেছেন। ${moodPeriodSummary}`,
        )
      : view === 'episodes'
        ? tr(
            `In the last 30 days, you recorded ${episodeTotal} episode${episodeTotal === 1 ? '' : 's'}. ${episodePeriodSummary}`,
            `গত 30 দিনে আপনি ${episodeTotal}টি এপিসোড লিখেছেন। ${episodePeriodSummary}`,
          )
        : recordedTotal === 0
          ? tr('No mood check-ins or episodes are recorded in the last 30 days.', 'গত 30 দিনে কোনো মেজাজ চেক-ইন বা এপিসোড লেখা নেই।')
          : tr(
              `In the last 30 days, you recorded ${moodTotal} mood check-in${moodTotal === 1 ? '' : 's'} and ${episodeTotal} episode${episodeTotal === 1 ? '' : 's'}. ${moodPeriodSummary} ${episodePeriodSummary}`,
              `গত 30 দিনে আপনি ${moodTotal}টি মেজাজ চেক-ইন ও ${episodeTotal}টি এপিসোড লিখেছেন। ${moodPeriodSummary} ${episodePeriodSummary}`,
            );
  const activeBucket = hoveredDay ? buckets[hoveredDay.index] : null;

  return (
    <Card className="mb-4 border-glow-400/20">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-lg text-mist-50">{tr('30-day trend', '30 দিনের ধারা')}</h3>
          <p className="mt-1 text-xs text-mist-500">{tr('Mood score (1 low – 5 calm) and episode count', 'মেজাজের স্কোর (1 মন খারাপ – 5 শান্ত) ও এপিসোডের সংখ্যা')}</p>
        </div>
      </div>

      {recordedTotal > 0 && (
        <dl className="mb-3 grid grid-cols-3 gap-2 text-center">
          {[
            [tr('Mood avg · 15d', 'মেজাজ গড় · 15 দিন'), recentMoodAverage !== null ? `${recentMoodAverage.toFixed(1)} / 5` : '—'],
            [tr('Episodes · 15d', 'এপিসোড · 15 দিন'), String(latestFifteenEpisodeCount)],
            [tr('Recorded days', 'লেখা দিন'), `${recordedDays} / 30`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-night-700/60 bg-night-900/45 px-3 py-2.5">
              <dd className="font-display text-lg tabular-nums text-mist-50">{value}</dd>
              <dt className="mt-0.5 text-xs leading-tight text-mist-400">{label}</dt>
            </div>
          ))}
        </dl>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={tr('Choose which progress trends to show', 'কোন অগ্রগতির ধারা দেখাবেন বেছে নিন')}
          className="flex w-full flex-wrap gap-1 rounded-2xl border border-night-700 bg-night-900/40 p-1 sm:inline-flex sm:w-auto sm:flex-nowrap sm:rounded-full"
        >
        {([
          ['both', 'All activity'],
          ['moods', 'Mood check-ins'],
          ['episodes', 'Episodes'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            aria-label={tr(
              `Show ${label.toLowerCase()} on the chart`,
              {
                both: 'চার্টে সব কার্যকলাপ দেখান',
                moods: 'চার্টে মেজাজ চেক-ইন দেখান',
                episodes: 'চার্টে এপিসোড দেখান',
              }[id],
            )}
            onClick={() => {
              setView(id);
              setHoveredDay(null);
            }}
            className={`flex min-h-11 flex-1 items-center justify-center rounded-xl px-2.5 py-2 text-center text-xs font-medium leading-tight whitespace-normal transition-colors sm:flex-none sm:whitespace-nowrap sm:rounded-full sm:px-3 ${
              view === id
                ? 'bg-glow-400/15 text-glow-300 shadow-sm'
                : 'text-mist-500 hover:bg-night-800 hover:text-mist-300'
            }`}
          >
            {id === 'moods' && (
              <span className="mr-1.5 inline-block h-0.5 w-3 shrink-0 align-middle rounded-full bg-glow-400" />
            )}
            {id === 'episodes' && (
              <span className="mr-1.5 inline-block h-2.5 w-2.5 shrink-0 align-middle rounded-sm bg-softblue-300" />
            )}
            {tr(label, { both: 'সব কার্যকলাপ', moods: 'মেজাজ চেক-ইন', episodes: 'এপিসোড' }[id])}
          </button>
        ))}
        </div>
      </div>

      {visibleTotal === 0 ? (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {view === 'moods'
            ? tr('Your check-in trend will appear here as mood check-ins accumulate.', 'মেজাজ চেক-ইন জমতে থাকলে আপনার চেক-ইনের ধারা এখানে দেখা যাবে।')
            : view === 'episodes'
              ? tr('Your episode trend will appear here as you log episodes.', 'এপিসোড লিখতে থাকলে আপনার এপিসোডের ধারা এখানে দেখা যাবে।')
              : tr('Your 30-day trend will appear here as mood check-ins and episodes accumulate.', 'মেজাজ চেক-ইন ও এপিসোড জমতে থাকলে আপনার 30 দিনের ধারা এখানে দেখা যাবে।')}
        </p>
      ) : visibleTotal < 3 ? (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {view === 'episodes'
            ? tr('A few episodes are here. Trends will become clearer as you continue logging.', 'এখানে কয়েকটি এপিসোড আছে। লিখতে থাকলে ধারা আরও পরিষ্কার হবে।')
            : tr('A few records are here. Gentle trends will become clearer as you keep checking in.', 'এখানে কয়েকটি রেকর্ড আছে। চেক-ইন করতে থাকলে মৃদু ধারা আরও পরিষ্কার হবে।')}
        </p>
      ) : null}

      {view !== 'both' && (
        <section
          aria-label={view === 'episodes' ? tr('30-day episode trend report', '30 দিনের এপিসোড ধারার প্রতিবেদন') : tr('30-day mood progress report', '30 দিনের মেজাজ অগ্রগতির প্রতিবেদন')}
          className="mb-4 rounded-2xl border border-night-700/70 bg-night-900/40 p-4"
        >
          <h4 className="mb-3 text-sm font-medium text-mist-100">
            {view === 'episodes' ? tr('Episode progress', 'এপিসোডের অগ্রগতি') : tr('Mood check-in progress', 'মেজাজ চেক-ইনের অগ্রগতি')}
          </h4>
          {view === 'moods' ? (
            <>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {moodTrendMessage}
              </p>
              <div className="mb-2 flex justify-between gap-3 text-xs text-mist-500">
                <span>
                  {tr(`Previous 15 days: ${moodComparisonReady ? firstMoodAverage.toFixed(1) : '—'} / 5`, `আগের 15 দিন: ${moodComparisonReady ? firstMoodAverage.toFixed(1) : '—'} / 5`)}
                </span>
                <span>
                  {tr(`Latest 15 days: ${moodComparisonReady ? recentMoodAverage.toFixed(1) : '—'} / 5`, `সর্বশেষ 15 দিন: ${moodComparisonReady ? recentMoodAverage.toFixed(1) : '—'} / 5`)}
                </span>
              </div>
              {moodComparisonReady && (
                <div
                  role="progressbar"
                  aria-label={progressLabel}
                  aria-valuemin={1}
                  aria-valuemax={5}
                  aria-valuenow={progressValue}
                  className="h-2 overflow-hidden rounded-full bg-night-700"
                >
                  <div
                    className={`h-full rounded-full transition-[width] ${progressColor}`}
                    style={{ width: `${(progressValue / 5) * 100}%` }}
                  />
                </div>
              )}
              <p className="mt-2 text-xs leading-relaxed text-mist-500">
                {tr('Uses all five mood types: low (1), tense (2), anxious (3), okay (4), calm (5). This is a simple summary of your entries, not a clinical measure.', 'পাঁচটি মেজাজের ধরনই ব্যবহার হয়: মন খারাপ (1), টানটান (2), উদ্বিগ্ন (3), ঠিক আছে (4), শান্ত (5)। এটি আপনার লেখার সহজ সংক্ষেপ, চিকিৎসাগত পরিমাপ নয়।')}
              </p>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {episodeTrendMessage}
              </p>
              <div className="mb-2 flex justify-between gap-3 text-xs text-mist-500">
                <span>
                  {tr(`Previous: ${previousFifteenEpisodeCount} logs`, `আগের: ${previousFifteenEpisodeCount}টি লগ`)}
                </span>
                <span>
                  {tr(`Latest: ${latestFifteenEpisodeCount} logs`, `সর্বশেষ: ${latestFifteenEpisodeCount}টি লগ`)}
                </span>
              </div>
              {episodeProgressValue !== null && (
                <div
                  role="progressbar"
                  aria-label={tr('Lower average self-reported episode intensity', 'নিজে জানানো এপিসোডের গড় তীব্রতা কম')}
                  aria-valuemin={1}
                  aria-valuemax={10}
                  aria-valuenow={latestFifteenAverageIntensity ?? undefined}
                  aria-valuetext={tr(`Average intensity ${latestFifteenAverageIntensity?.toFixed(1)} out of 10; lower means less intense`, `গড় তীব্রতা 10-এর মধ্যে ${latestFifteenAverageIntensity?.toFixed(1)}; কম মানে কম তীব্র`)}
                  className="h-2 overflow-hidden rounded-full bg-night-700"
                >
                  <div
                    className={`h-full rounded-full transition-[width] ${episodeProgressColor}`}
                    style={{ width: `${episodeProgressValue}%` }}
                  />
                </div>
              )}
              <p className="mt-2 text-xs leading-relaxed text-mist-500">
                {tr('The bar reflects average self-reported intensity (1–10); lower intensity fills more of the bar. Based on your entries, not a clinical measure.', 'বারটি নিজে জানানো গড় তীব্রতা (1–10) দেখায়; তীব্রতা কম হলে বার বেশি ভরে। আপনার লেখার উপর ভিত্তি করে, চিকিৎসাগত পরিমাপ নয়।')}
              </p>
            </>
          )}
        </section>
      )}

      <div className="relative mx-auto w-full max-w-[880px] rounded-2xl border border-night-700/40 bg-night-950/25 p-2 sm:p-3">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-auto w-full rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400"
          role="img"
          aria-label={tr('30-day trend chart', '30 দিনের ধারার চার্ট')}
          aria-describedby="trend-summary"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const current = hoveredDay?.index ?? TREND_DAYS - 1;
            const next = Math.max(0, Math.min(TREND_DAYS - 1, current + (event.key === 'ArrowRight' ? 1 : -1)));
            const bounds = event.currentTarget.getBoundingClientRect();
            setHoveredDay({
              index: next,
              left: Math.max(110, Math.min(bounds.width - 110, (x(next) / chartWidth) * bounds.width)),
              top: 8,
              placement: 'below',
            });
          }}
          onFocus={() => {
            if (!hoveredDay) setHoveredDay({ index: TREND_DAYS - 1, left: 220, top: 8, placement: 'below' });
          }}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const chartX = ((event.clientX - bounds.left) / bounds.width) * chartWidth;
            const pointerY = event.clientY - bounds.top;
            const placement = pointerY > 72 ? 'above' : 'below';
            const index = Math.max(
              0,
              Math.min(
                TREND_DAYS - 1,
                Math.round(((chartX - TREND_LEFT) / plotWidth) * (TREND_DAYS - 1)),
              ),
            );
            setHoveredDay({
              index,
              left: Math.max(110, Math.min(bounds.width - 110, event.clientX - bounds.left)),
              top: placement === 'above' ? pointerY - 8 : pointerY + 8,
              placement,
            });
          }}
          onPointerLeave={() => setHoveredDay(null)}
        >
          <defs>
            <linearGradient id="trend-mood-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-glow-400)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--color-glow-400)" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {yTicks.map((tickValue) => {
            const yPosition = y(tickValue);
            return (
              <g key={tickValue}>
                <line
                  x1={TREND_LEFT}
                  x2={chartWidth - TREND_RIGHT}
                  y1={yPosition}
                  y2={yPosition}
                  className="stroke-mist-500/20"
                  strokeWidth="1"
                  strokeDasharray={tickValue === 0 ? undefined : '3 5'}
                />
                <text
                  x={TREND_LEFT - 8}
                  y={yPosition + 3}
                  textAnchor="end"
                  className="fill-mist-500 [font-size:14px] sm:[font-size:12px]"
                >
                  {tickValue}
                </text>
              </g>
            );
          })}

          {showMoods && showEpisodes && episodeTicks.map((tickValue) => (
            <text key={`ep-${tickValue}`} x={chartWidth - TREND_RIGHT + 6} y={yEpisode(tickValue) + 3} className="fill-softblue-300/80 [font-size:11px]">
              {tickValue}
            </text>
          ))}
          <line x1={x(TREND_DAYS - 1)} x2={x(TREND_DAYS - 1)} y1={TREND_TOP} y2={chartBottom} className="stroke-mist-500/40" strokeDasharray="2 4" />
          {hoveredDay && (
            <line x1={x(hoveredDay.index)} x2={x(hoveredDay.index)} y1={TREND_TOP} y2={chartBottom} className="stroke-glow-400/50" strokeWidth="1.5" />
          )}
          {showEpisodes && buckets.map((bucket, index) =>
            bucket.episodes > 0 ? (
              <rect
                key={bucket.key}
                x={x(index) - barWidth / 2}
                y={yEpisode(bucket.episodes)}
                width={barWidth}
                height={Math.max(3, chartBottom - yEpisode(bucket.episodes))}
                rx="3"
                className="fill-softblue-300"
                opacity={hoveredDay?.index === index ? 1 : 0.45 + Math.min(0.4, (bucket.episodeIntensityTotal / bucket.episodes / 10) * 0.4)}
              />
            ) : null,
          )}

          {showMoods && moodSegments.map((segment) =>
            segment.length > 1 ? (
              <path
                key={`area-${segment[0].index}`}
                d={areaPath(segment)}
                fill="url(#trend-mood-area)"
                aria-hidden="true"
              />
            ) : null,
          )}
          {showMoods && moodSegments.flatMap((segment) =>
            segment.length === 1
              ? [<path key={`link-${segment[0].index}`} d={smoothPath(segment)} fill="none" className="stroke-glow-400" strokeWidth="3" strokeLinecap="round" />]
              : segment.slice(0, -1).map((point, i) => (
                <path key={`link-${point.index}`} d={smoothPath([point, segment[i + 1]])} fill="none" className="stroke-glow-400" strokeWidth="3" strokeLinecap="round" />
              )),
          )}
          {showMoods && moodSegments.slice(0, -1).map((segment, i) => {
            const from = segment[segment.length - 1];
            const to = moodSegments[i + 1][0];
            return (
              <line key={`gap-${from.index}`} x1={from.px} y1={from.py} x2={to.px} y2={to.py} className="stroke-glow-400/45" strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" />
            );
          })}
          {showMoods && rollingPoints.length > 1 && (
            <path
              d={smoothPath(rollingPoints)}
              fill="none"
              className="stroke-mist-300/60"
              strokeWidth="1.5"
              strokeDasharray="5 4"
              strokeLinecap="round"
            />
          )}
          {showMoods && buckets.map((bucket, index) => {
            const score = moodScore(bucket);
            if (score === null) return null;
            const isLatest = latestMood?.key === bucket.key;
            return (
              <circle
                key={`mood-${bucket.key}`}
                cx={x(index)}
                cy={yMood(score)}
                r={hoveredDay?.index === index ? 5 : isLatest ? 4.5 : 3}
                className="fill-glow-400 stroke-night-950"
                strokeWidth={isLatest || hoveredDay?.index === index ? 2 : 1}
              />
            );
          })}

          {(isNarrow ? [0, 14, 29] : [0, 7, 14, 21, 29]).map((index) => (
            <text
              key={buckets[index].key}
              x={x(index)}
              y={chartHeight - 8}
              textAnchor={index === 29 ? 'end' : index === 0 ? 'start' : 'middle'}
              className="fill-mist-500 text-xs"
            >
              {buckets[index].date.toLocaleDateString(dateLocale, {
                month: 'short',
                day: 'numeric',
              })}
            </text>
          ))}
        </svg>
        {activeBucket && hoveredDay && (
          <div
            role="tooltip"
            className={`pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-night-600 bg-night-950 px-3 py-2 text-xs text-mist-100 shadow-lg ${
              hoveredDay.placement === 'above' ? '-translate-y-full' : ''
            }`}
            style={{ left: hoveredDay.left, top: hoveredDay.top }}
          >
            <p className="mb-1 font-medium text-mist-50">
              {activeBucket.date.toLocaleDateString(dateLocale, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </p>
            {showMoods && (
              <p>{activeBucket.moods > 0
                ? tr(`Mood ${(activeBucket.moodScoreTotal / activeBucket.moods).toFixed(1)} / 5`, `মেজাজ ${(activeBucket.moodScoreTotal / activeBucket.moods).toFixed(1)} / 5`)
                : tr('No mood check-in', 'মেজাজ চেক-ইন নেই')}</p>
            )}
            {showEpisodes && (
              <p>{activeBucket.episodes > 0
                ? tr(`${activeBucket.episodes} episode${activeBucket.episodes === 1 ? '' : 's'} · avg intensity ${(activeBucket.episodeIntensityTotal / activeBucket.episodes).toFixed(1)} / 10`, `${activeBucket.episodes}টি এপিসোড · গড় তীব্রতা ${(activeBucket.episodeIntensityTotal / activeBucket.episodes).toFixed(1)} / 10`)
                : tr('No episodes', 'এপিসোড নেই')}</p>
            )}
          </div>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-mist-400" aria-hidden="true">
        {showMoods && <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded bg-glow-400" />{tr('Mood score', 'মেজাজের স্কোর')}</span>}
        {showMoods && rollingPoints.length > 1 && <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0 w-4 border-t border-dashed border-glow-300" />{tr('7-day average', '7 দিনের গড়')}</span>}
        {showEpisodes && <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-softblue-300" />{tr('Episodes (darker = stronger)', 'এপিসোড (গাঢ় = বেশি তীব্র)')}</span>}
        <span>{tr('Tap, hover, or use ← → keys', 'ট্যাপ, হোভার, বা ← → কী ব্যবহার করুন')}</span>
      </div>
      <p id="trend-summary" className="sr-only">
        {summary}
      </p>
      {(
        <details className="mt-3 border-t border-night-700/70 pt-3">
          <summary className="w-fit cursor-pointer rounded text-xs font-medium text-mist-300 underline decoration-mist-500/50 underline-offset-4 hover:text-mist-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400">
            {tr('View daily data for the last 30 days', 'গত 30 দিনের প্রতিদিনের তথ্য দেখুন')}
          </summary>
          <div className="mt-3 max-h-72 overflow-y-auto overflow-x-hidden rounded-xl border border-night-700/70 sm:overflow-auto">
            <table className="responsive-data-table w-full border-collapse text-left text-xs">
              <caption className="sr-only">
                {tr('Daily mood check-in and episode counts for the last 30 days', 'গত 30 দিনের প্রতিদিনের মেজাজ চেক-ইন ও এপিসোডের সংখ্যা')}
              </caption>
              <thead className="sticky top-0 bg-night-900 text-mist-300">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">{tr('Date', 'তারিখ')}</th>
                  {showMoods && (
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      {tr('Mood score', 'মেজাজের স্কোর')}
                    </th>
                  )}
                  {showEpisodes && (
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      {tr('Episodes', 'এপিসোড')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-night-700/50 text-mist-300">
                {buckets.map((bucket) => (
                  <tr key={`daily-${bucket.key}`}>
                    <th scope="row" className="whitespace-nowrap px-3 py-2 font-normal">
                      {bucket.date.toLocaleDateString(dateLocale, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </th>
                    {showMoods && (
                      <td data-label={tr('Mood score', 'মেজাজের স্কোর')} className="px-3 py-2 text-right">{bucket.moods > 0 ? (bucket.moodScoreTotal / bucket.moods).toFixed(1) : '—'}</td>
                    )}
                    {showEpisodes && (
                      <td data-label={tr('Episodes', 'এপিসোড')} className="px-3 py-2 text-right">{bucket.episodes}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Card>
  );
}
