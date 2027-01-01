/**
 * Quick daily sleep log (last night's hours + quality) with a simple
 * descriptive view of sleep alongside that day's mood check-ins.
 * Missing nights render as gaps, never as zero hours. No scoring,
 * no causation claims — just both series side by side.
 */
import { useEffect, useMemo, useState } from 'react';
import { addItem, replaceUserDoc, updateItem } from '../lib/db';
import {
  canonicalMoodByDate,
  sleepLogId,
  type MoodLogWithId,
} from '../lib/canonicalData';
import { latestSleepByDate } from '../lib/dashboardSummary';
import { localDateKey } from '../lib/streak';
import type { MoodLog, SleepLog } from '../types';
import { Card } from './ui';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';

const QUALITIES: { id: SleepLog['quality']; labelKey: StringKey }[] = [
  { id: 'poor', labelKey: 'sleep.poor' },
  { id: 'okay', labelKey: 'sleep.okay' },
  { id: 'good', labelKey: 'sleep.good' },
  { id: 'great', labelKey: 'sleep.great' },
];

export default function SleepLogCard({
  uid,
  moods,
  sleepLogs,
  loading,
}: {
  uid: string | null;
  moods: MoodLog[];
  /** Lifted to the Dashboard so the today strip and this card agree. */
  sleepLogs: (SleepLog & {
    id: string;
    source?: string;
    linkedCheckinDate?: string;
    localDate?: string;
    updatedAt?: number;
  })[];
  loading: boolean;
}) {
  const { t, language, tr } = useLanguage();
  const [days, setDays] = useState<14 | 30>(14);
  const [hours, setHours] = useState('7');
  const [quality, setQuality] = useState<SleepLog['quality']>('okay');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const todayKey = localDateKey();
  // Duplicate dates (older clients appended): latest entry wins, matching
  // the Dashboard summary — never the oldest.
  const todayEntry = latestSleepByDate(sleepLogs).get(todayKey);

  // Prefill today's entry so it can be edited the same day.
  useEffect(() => {
    if (todayEntry) {
      setHours(String(todayEntry.hours));
      setQuality(todayEntry.quality);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayEntry?.id]);

  const save = async () => {
    if (!uid || saving) return;
    const parsed = Number(hours);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 24) {
      setError(t('sleep.hoursError'));
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      if (todayEntry) {
        if (
          todayEntry.id === sleepLogId(todayKey) ||
          todayEntry.source === 'checkin'
        ) {
          // Editing the check-in-derived doc in the sleep card makes
          // it a manual record: drop the check-in linkage so
          // deleting the check-in later cannot delete this sleep
          // record (P1-2). Replace drops the stale fields.
          const { id: _id, linkedCheckinDate: _linked, ...rest } = todayEntry;
          await replaceUserDoc(uid, 'sleepLogs', todayEntry.id, {
            ...rest,
            date: todayKey,
            hours: parsed,
            quality,
            source: 'sleep-log',
            updatedAt: Date.now(),
            localDate: todayKey,
          });
        } else {
          await updateItem(uid, 'sleepLogs', todayEntry.id, {
            hours: parsed,
            quality,
            // Canonical picking is by updatedAt: without the bump a
            // stale check-in copy overwrites this edit on next save.
            updatedAt: Date.now(),
            localDate: todayKey,
          });
        }
      } else {
        await addItem(uid, 'sleepLogs', {
          date: todayKey,
          localDate: todayKey,
          hours: parsed,
          quality,
          updatedAt: Date.now(),
        });
      }
      setSaved(true);
    } catch {
      setError(t('sleep.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const rows = useMemo(() => {
    const sleepByDate = latestSleepByDate(sleepLogs);
    const moodByDate = canonicalMoodByDate(moods as MoodLogWithId[]);
    const result: {
      key: string;
      date: Date;
      sleep: SleepLog | null;
      mood: MoodLog['mood'] | null;
    }[] = [];
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const key = localDateKey(date);
      result.push({
        key,
        date,
        sleep: sleepByDate.get(key) ?? null,
        mood: moodByDate.get(key)?.mood ?? null,
      });
    }
    return result;
  }, [sleepLogs, moods, days]);

  const pairedCount = rows.filter((r) => r.sleep && r.mood).length;

  return (
    <Card className="border-glow-400/20 bg-glow-500/5">
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {t('sleep.title')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-500">
        {t('sleep.sub')}
      </p>
      {!uid && (
        <p className="mb-3 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-xs leading-relaxed text-mist-100">
          {tr(
            'Sleep logs save to an account. As a guest, today’s check-in keeps your sleep and mood on this device — no account needed.',
            'ঘুমের লগ অ্যাকাউন্টে সংরক্ষিত হয়। অতিথি হিসেবে আজকের চেক-ইন আপনার ঘুম ও মেজাজ এই ডিভাইসেই রাখে — অ্যাকাউন্ট লাগে না।',
          )}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-mist-300">
          {t('sleep.hours')}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            max="24"
            step="0.5"
            value={hours}
            disabled={!uid}
            onChange={(e) => setHours(e.target.value)}
            className="mt-1 block min-h-11 w-24 rounded-xl border border-night-700/60 bg-night-900/60 px-3 py-2 text-sm text-mist-50"
          />
        </label>
        <div>
          <span className="text-xs text-mist-300">{t('sleep.quality')}</span>
          <div
            className="mt-1 flex flex-wrap gap-1.5"
            role="group"
            aria-label={t('sleep.quality')}
          >
            {QUALITIES.map((q) => (
              <button
                key={q.id}
                type="button"
                aria-pressed={quality === q.id}
                disabled={!uid}
                onClick={() => setQuality(q.id)}
                className={`min-h-11 rounded-full border px-3.5 text-xs font-medium ${
                  quality === q.id
                    ? 'border-glow-400/60 bg-glow-500/20 text-mist-50'
                    : 'border-night-700/60 text-mist-300 hover:border-glow-400/30'
                }`}
              >
                {t(q.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving || !uid}
          className="min-h-11 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 py-2 text-sm font-medium text-glow-300 hover:bg-glow-400/25 disabled:opacity-60"
        >
          {saving
            ? t('sleep.saving')
            : todayEntry
              ? t('sleep.update')
              : t('sleep.log')}
        </button>
      </div>
      {saved && (
        <p className="mt-2 text-xs text-glow-300">{t('sleep.noted')}</p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-2 text-xs leading-relaxed text-rosesoft-300"
        >
          {error}
        </p>
      )}

      <div className="mt-4 border-t border-night-700/70 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-medium text-mist-100">
            {t('sleep.sideBySide')}
          </h4>
          <div
            role="group"
            aria-label={t('sleep.daysChoice')}
            className="inline-flex gap-1 rounded-full border border-night-700 bg-night-900/40 p-1"
          >
            {([14, 30] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={days === n}
                onClick={() => setDays(n)}
                className={`min-h-11 rounded-full px-3.5 text-xs font-medium ${
                  days === n
                    ? 'bg-glow-400/15 text-glow-300'
                    : 'text-mist-500 hover:text-mist-300'
                }`}
              >
                {t('sleep.days', { n })}
              </button>
            ))}
          </div>
        </div>
        {loading ? (
          <p className="text-sm text-mist-500">{t('sleep.loading')}</p>
        ) : (
          <div
            role="region"
            aria-label={t('sleep.caption', { days })}
            tabIndex={0}
            className="max-h-64 overflow-y-auto overflow-x-hidden rounded-xl border border-night-700/70 focus-visible:outline-2 focus-visible:outline-glow-400 sm:overflow-auto"
          >
            <table className="responsive-data-table w-full border-collapse text-left text-xs">
              <caption className="sr-only">
                {t('sleep.caption', { days })}
              </caption>
              <thead className="sticky top-0 bg-night-900 text-mist-300">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('sleep.date')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('sleep.sleep')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('sleep.moodThatDay')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-night-700/50 text-mist-300">
                {rows.map((row) => (
                  <tr key={row.key}>
                    <th
                      scope="row"
                      className="px-3 py-2 font-normal sm:whitespace-nowrap"
                    >
                      {row.date.toLocaleDateString(
                        language === 'bn' ? 'bn-BD' : undefined,
                        {
                          month: 'short',
                          day: 'numeric',
                        },
                      )}
                    </th>
                    <td data-label={t('sleep.sleep')} className="px-3 py-2">
                      {row.sleep ? (
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-block h-2 rounded-full bg-softblue-300/80"
                            style={{
                              width: `${Math.min(100, (row.sleep.hours / 12) * 100)}px`,
                              maxWidth: '72px',
                            }}
                          />
                          {tr(`${row.sleep.hours}h`, `${row.sleep.hours} ঘণ্টা`)}{' '}
                          · {t(`sleep.${row.sleep.quality}` as StringKey)}
                        </span>
                      ) : (
                        <>
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">{t('sleep.noEntry')}</span>
                        </>
                      )}
                    </td>
                    <td
                      data-label={t('sleep.moodThatDay')}
                      className="px-3 py-2"
                    >
                      {row.mood ? (
                        t(
                          `dash.mood${row.mood[0].toUpperCase()}${row.mood.slice(1)}` as StringKey,
                        )
                      ) : (
                        <>
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">{t('sleep.noMood')}</span>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs leading-relaxed text-mist-500">
          {t('sleep.note')}
          {pairedCount < 14 ? t('sleep.noteMore') : ''}
        </p>
      </div>
    </Card>
  );
}
