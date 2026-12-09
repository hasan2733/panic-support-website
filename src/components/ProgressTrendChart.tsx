import { useMemo, useState } from 'react';
import type { Episode, MoodLog } from '../types';
import { Card } from './ui';

const TREND_DAYS = 30;
const TREND_WIDTH = 600;
const TREND_HEIGHT = 220;
const TREND_LEFT = 36;
const TREND_RIGHT = 12;
const TREND_TOP = 12;
const TREND_BOTTOM = 32;
const MIN_PERIOD_RECORDS = 3;

type TrendView = 'both' | 'moods' | 'episodes';

const MOOD_SCORE: Record<MoodLog['mood'], number> = {
  low: 1,
  tense: 2,
  anxious: 3,
  okay: 4,
  calm: 5,
};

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
  loading,
}: {
  moods: MoodLog[];
  episodes: Episode[];
  loading: boolean;
}) {
  const [hoveredDay, setHoveredDay] = useState<{
    index: number;
    left: number;
    top: number;
    placement: 'above' | 'below';
  } | null>(null);
  const [view, setView] = useState<TrendView>('both');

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
    moods.forEach((mood) => {
      const bucket = byKey.get(localDateKey(new Date(mood.createdAt)));
      if (bucket) {
        bucket.moods += 1;
        bucket.moodScoreTotal += MOOD_SCORE[mood.mood];
      }
    });
    episodes.forEach((episode) => {
      const bucket = byKey.get(localDateKey(new Date(episode.createdAt)));
      if (bucket) {
        bucket.episodes += 1;
        bucket.episodeIntensityTotal += episode.intensity;
      }
    });
    return result;
  }, [moods, episodes]);

  if (loading) {
    return (
      <Card className="mb-4">
        <p className="text-sm text-mist-500">Loading your 30-day trend…</p>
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
  const progressLabel = 'Average self-reported mood indicator, from low to calm';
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

  const plotWidth = TREND_WIDTH - TREND_LEFT - TREND_RIGHT;
  const plotHeight = TREND_HEIGHT - TREND_TOP - TREND_BOTTOM;
  const chartBottom = TREND_HEIGHT - TREND_BOTTOM;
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
        ? 'Your episode logs have stayed at zero recently.'
        : 'Keep logging episodes to build a clearer picture over time.'
      : episodeChange === 0
        ? 'Your episode logs have stayed about the same recently.'
        : `Episode logs are ${episodeChange < 0 ? 'down' : 'up'} ${Math.abs(episodePercentChange ?? 0)}% recently.`;
  const moodTrendMessage = !moodComparisonReady
    ? 'Keep checking in to build a clearer picture of your mood patterns over time.'
    : moodChange === 0
      ? 'Your mood check-ins have stayed about the same recently.'
      : `Your recent mood check-ins are trending ${
          moodChange! > 0 ? 'calmer' : 'lower'
        }.`;
  const moodPeriodSummary =
    `Previous 15 days: ${firstMoodCount} mood check-ins. Latest 15 days: ${recentMoodCount} mood check-ins. ${moodTrendMessage}`;
  const episodePeriodSummary =
    `Previous 15 days: ${previousFifteenEpisodeCount} episode logs. Latest 15 days: ${latestFifteenEpisodeCount} episode logs. ${episodeTrendMessage}`;
  const summary =
    view === 'moods'
      ? `In the last 30 days, you recorded ${moodTotal} mood check-in${moodTotal === 1 ? '' : 's'}. ${moodPeriodSummary}`
      : view === 'episodes'
        ? `In the last 30 days, you recorded ${episodeTotal} episode${episodeTotal === 1 ? '' : 's'}. ${episodePeriodSummary}`
        : recordedTotal === 0
          ? 'No mood check-ins or episodes are recorded in the last 30 days.'
          : `In the last 30 days, you recorded ${moodTotal} mood check-in${moodTotal === 1 ? '' : 's'} and ${episodeTotal} episode${episodeTotal === 1 ? '' : 's'}. ${moodPeriodSummary} ${episodePeriodSummary}`;
  const activeBucket = hoveredDay ? buckets[hoveredDay.index] : null;

  return (
    <Card className="mb-4 border-glow-400/20">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h3 className="font-display text-lg text-mist-50">30-day trend</h3>
          <p className="mt-1 text-xs text-mist-500">Daily mood check-ins and episodes</p>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Choose which progress trends to show"
          className="inline-flex flex-wrap gap-1 rounded-full border border-night-700 bg-night-900/40 p-1"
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
            aria-label={`Show ${label.toLowerCase()} on the chart`}
            onClick={() => {
              setView(id);
              setHoveredDay(null);
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              view === id
                ? 'bg-glow-400/15 text-glow-300 shadow-sm'
                : 'text-mist-500 hover:bg-night-800 hover:text-mist-300'
            }`}
          >
            {id === 'moods' && (
              <span className="mr-1.5 inline-block h-0.5 w-3 align-middle rounded-full bg-glow-400" />
            )}
            {id === 'episodes' && (
              <span className="mr-1.5 inline-block h-2.5 w-2.5 align-middle rounded-sm bg-softblue-300" />
            )}
            {label}
          </button>
        ))}
        </div>
      </div>

      {visibleTotal === 0 ? (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {view === 'moods'
            ? 'Your check-in trend will appear here as mood check-ins accumulate.'
            : view === 'episodes'
              ? 'Your episode trend will appear here as you log episodes.'
              : 'Your 30-day trend will appear here as mood check-ins and episodes accumulate.'}
        </p>
      ) : visibleTotal < 3 ? (
        <p className="mb-3 text-sm leading-relaxed text-mist-300">
          {view === 'episodes'
            ? 'A few episodes are here. Trends will become clearer as you continue logging.'
            : 'A few records are here. Gentle trends will become clearer as you keep checking in.'}
        </p>
      ) : null}

      {view !== 'both' && (
        <section
          aria-label={view === 'episodes' ? '30-day episode trend report' : '30-day mood progress report'}
          className="mb-4 rounded-2xl border border-night-700/70 bg-night-900/40 p-4"
        >
          <h4 className="mb-3 text-sm font-medium text-mist-100">
            {view === 'episodes' ? 'Episode progress' : 'Mood check-in progress'}
          </h4>
          {view === 'moods' ? (
            <>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {moodTrendMessage}
              </p>
              <div className="mb-2 flex justify-between gap-3 text-xs text-mist-500">
                <span>
                  Previous 15 days: {moodComparisonReady ? firstMoodAverage.toFixed(1) : '—'} / 5
                </span>
                <span>
                  Latest 15 days: {moodComparisonReady ? recentMoodAverage.toFixed(1) : '—'} / 5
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
                Uses all five mood types: low (1), tense (2), anxious (3), okay (4), calm (5). This is a simple summary of your entries, not a clinical measure.
              </p>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm leading-relaxed text-mist-300">
                {episodeTrendMessage}
              </p>
              <div className="mb-2 flex justify-between gap-3 text-xs text-mist-500">
                <span>
                  Previous: {previousFifteenEpisodeCount} logs
                </span>
                <span>
                  Latest: {latestFifteenEpisodeCount} logs
                </span>
              </div>
              {episodeProgressValue !== null && (
                <div
                  role="progressbar"
                  aria-label="Lower average self-reported episode intensity"
                  aria-valuemin={1}
                  aria-valuemax={10}
                  aria-valuenow={latestFifteenAverageIntensity ?? undefined}
                  aria-valuetext={`Average intensity ${latestFifteenAverageIntensity?.toFixed(1)} out of 10; lower means less intense`}
                  className="h-2 overflow-hidden rounded-full bg-night-700"
                >
                  <div
                    className={`h-full rounded-full transition-[width] ${episodeProgressColor}`}
                    style={{ width: `${episodeProgressValue}%` }}
                  />
                </div>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-mist-500">
                The bar reflects average self-reported intensity (1–10); lower intensity fills more of the bar. Based on your entries, not a clinical measure.
              </p>
            </>
          )}
        </section>
      )}

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`}
          className="h-auto w-full"
          role="img"
          aria-label="30-day trend chart"
          aria-describedby="trend-summary"
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const chartX = ((event.clientX - bounds.left) / bounds.width) * TREND_WIDTH;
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
                  x2={TREND_WIDTH - TREND_RIGHT}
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
                  className="fill-mist-500"
                  fontSize="10"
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

          {[0, 7, 14, 21, 29].map((index) => (
            <text
              key={buckets[index].key}
              x={x(index)}
              y={TREND_HEIGHT - 8}
              textAnchor={index === 29 ? 'end' : index === 0 ? 'start' : 'middle'}
              className="fill-mist-500"
              fontSize="10"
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
            {showMoods && <p>{activeBucket.moods} mood check-ins</p>}
            {showEpisodes && <p>{activeBucket.episodes} episodes</p>}
          </div>
        )}
      </div>
      <p id="trend-summary" className="sr-only">
        {summary}
      </p>
      {view !== 'both' && (
        <details className="mt-3 border-t border-night-700/70 pt-3">
          <summary className="w-fit cursor-pointer rounded text-xs font-medium text-mist-300 underline decoration-mist-500/50 underline-offset-4 hover:text-mist-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400">
            View daily data for the last 30 days
          </summary>
          <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-night-700/70">
            <table className="w-full border-collapse text-left text-xs">
              <caption className="sr-only">
                Daily mood check-in and episode counts for the last 30 days
              </caption>
              <thead className="sticky top-0 bg-night-900 text-mist-300">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Date</th>
                  {showMoods && (
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Mood check-ins
                    </th>
                  )}
                  {showEpisodes && (
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Episodes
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
                      <td className="px-3 py-2 text-right">{bucket.moods}</td>
                    )}
                    {showEpisodes && (
                      <td className="px-3 py-2 text-right">{bucket.episodes}</td>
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
