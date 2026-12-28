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

const TREND_DAYS = 30;
const TREND_WIDTH = 600;
// Compact: at 260 the chart stretched to ~430px tall on desktop and
// dominated the dashboard. 180 + the max-width wrapper below keeps it
// readable without taking over the card.
const TREND_HEIGHT = 180;
const MOBILE_TREND_WIDTH = 360;
const MOBILE_TREND_HEIGHT = 200;
const TREND_LEFT = 36;
const TREND_RIGHT = 12;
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
  const { tr } = useLanguage();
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
  const maxValue = Math.max(
    1,
    ...buckets.map((bucket) =>
      Math.max(
        showMoods ? bucket.moods : 0,
        showEpisodes ? bucket.episodes : 0,
      ),
    ),
  );
  const yTickStep = Math.max(1, Math.ceil(maxValue / 4));
  const yTicks = Array.from(
    { length: Math.floor(maxValue / yTickStep) + 1 },
    (_, index) => index * yTickStep,
  );
  if (yTicks[yTicks.length - 1] !== maxValue) yTicks.push(maxValue);
  yTicks.sort((a, b) => b - a);
  const x = (index: number) =>
    TREND_LEFT + (index / (TREND_DAYS - 1)) * plotWidth;
  const y = (value: number) =>
    TREND_TOP + plotHeight - (value / maxValue) * plotHeight;
  const moodPath = buckets
    .map((bucket, index) =>
      `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(bucket.moods).toFixed(1)}`,
    )
    .join(' ');
  const barWidth = Math.max(3, (plotWidth / TREND_DAYS) * 0.42);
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
          <p className="mt-1 text-xs text-mist-500">{tr('Daily mood check-ins and episodes', 'প্রতিদিনের মেজাজ চেক-ইন ও এপিসোড')}</p>
        </div>
      </div>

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
              <p className="mt-2 text-[11px] leading-relaxed text-mist-500">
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
              <p className="mt-2 text-[11px] leading-relaxed text-mist-500">
                {tr('The bar reflects average self-reported intensity (1–10); lower intensity fills more of the bar. Based on your entries, not a clinical measure.', 'বারটি নিজে জানানো গড় তীব্রতা (1–10) দেখায়; তীব্রতা কম হলে বার বেশি ভরে। আপনার লেখার উপর ভিত্তি করে, চিকিৎসাগত পরিমাপ নয়।')}
              </p>
            </>
          )}
        </section>
      )}

      <div className="relative mx-auto w-full max-w-[760px]">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-auto w-full"
          role="img"
          aria-label={tr('30-day trend chart', '30 দিনের ধারার চার্ট')}
          aria-describedby="trend-summary"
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

          {showEpisodes && buckets.map((bucket, index) =>
            bucket.episodes > 0 ? (
              <rect
                key={bucket.key}
                x={x(index) - barWidth / 2}
                y={y(bucket.episodes)}
                width={barWidth}
                height={chartBottom - y(bucket.episodes)}
                rx="2"
                className="fill-softblue-300"
                opacity="0.72"
              />
            ) : null,
          )}

          {showMoods && (
            <path
              d={moodPath}
              fill="none"
              className="stroke-glow-400"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {showMoods && buckets.map((bucket, index) => (
            <circle
              key={`mood-${bucket.key}`}
              cx={x(index)}
              cy={y(bucket.moods)}
              r={bucket.moods > 0 ? 3 : 1.5}
              className={bucket.moods > 0 ? 'fill-glow-400' : 'fill-mist-500/40'}
            />
          ))}

          {(isNarrow ? [0, 14, 29] : [0, 7, 14, 21, 29]).map((index) => (
            <text
              key={buckets[index].key}
              x={x(index)}
              y={chartHeight - 8}
              textAnchor={index === 29 ? 'end' : index === 0 ? 'start' : 'middle'}
              className="fill-mist-500 text-xs"
            >
              {buckets[index].date.toLocaleDateString(undefined, {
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
              {activeBucket.date.toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </p>
            {showMoods && <p>{tr(`${activeBucket.moods} mood check-ins`, `${activeBucket.moods}টি মেজাজ চেক-ইন`)}</p>}
            {showEpisodes && <p>{tr(`${activeBucket.episodes} episodes`, `${activeBucket.episodes}টি এপিসোড`)}</p>}
          </div>
        )}
      </div>
      <p id="trend-summary" className="sr-only">
        {summary}
      </p>
      {view !== 'both' && (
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
                      {tr('Mood check-ins', 'মেজাজ চেক-ইন')}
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
                      {bucket.date.toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </th>
                    {showMoods && (
                      <td data-label={tr('Mood check-ins', 'মেজাজ চেক-ইন')} className="px-3 py-2 text-right">{bucket.moods}</td>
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
