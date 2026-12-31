/**
 * Check-in diagrams: horizontal stacked bars (7/30 days), egogram
 * reflection dots + 7-day rolling bars, and a data table.
 * Custom SVG/divs, no chart library. Every chart has "how to read" help.
 */
import { useState } from 'react';
import {
  EGO_STATES,
  TIME_CATEGORIES,
  dailyEgoMeans,
  isBackfilledCheckin,
  localDateKey,
  rollingEgo,
  shiftDateKey,
  timeTotal,
  type DailyCheckIn,
  type Lang,
} from '../lib/checkin';
import { isRomanBanglaActive, romanInline } from '../i18n/romanRuntime';
import { Card, SectionTitle } from './ui';

const L = (lang: Lang, en: string, bn: string) =>
  isRomanBanglaActive() ? romanInline(en, bn) : lang === 'bn' ? bn : en;

function HowToRead({ lang, en, bn }: { lang: Lang; en: string; bn: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-glow-300 underline-offset-2 hover:underline"
        aria-expanded={open}
      >
        {L(lang, 'How to read this', 'এটা কীভাবে পড়বেন')} {open ? '−' : '+'}
      </button>
      {open && <p className="mt-1.5 text-sm leading-relaxed text-mist-500">{L(lang, en, bn)}</p>}
    </div>
  );
}

export function TimeStackedBars({
  checkins,
  lang,
}: {
  checkins: DailyCheckIn[];
  lang: Lang;
}) {
  const [days, setDays] = useState<7 | 30>(7);
  const today = localDateKey();
  const byDate = new Map(checkins.map((c) => [c.date, c]));
  const rows = Array.from({ length: days }, (_, i) =>
    shiftDateKey(today, i - days + 1),
  );
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle
          sub={L(
            lang,
            'Each bar is one waking day, split into the six kinds of time.',
            'প্রতিটি বার একটা জেগে থাকা দিন, ছয় রকম সময়ে ভাগ করা।',
          )}
        >
          {L(lang, 'Where your time went', 'আপনার সময় কোথায় গেছে')}
        </SectionTitle>
        <div
          className="flex gap-1"
          role="group"
          aria-label={L(lang, 'range', 'সময়সীমা')}
        >
          {([7, 30] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                days === d
                  ? 'bg-glow-500/25 text-glow-300'
                  : 'bg-night-800 text-mist-500'
              }`}
            >
              {d} {L(lang, 'days', 'দিন')}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1">
        {TIME_CATEGORIES.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1.5 text-xs text-mist-500">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
            {c.name[lang]}
          </span>
        ))}
      </div>
      <div className="space-y-1.5">
        {rows.map((date) => {
          const c = byDate.get(date);
          const total = c ? timeTotal(c.time) : 0;
          return (
            <div key={date} className={`flex items-center gap-2.5 rounded-xl px-1.5 py-1 transition-colors ${date === today ? 'bg-glow-500/12 ring-1 ring-glow-400/35' : 'hover:bg-night-900/40'}`}>
              <span className="w-16 shrink-0 text-xs font-medium tabular-nums text-mist-400">{date === today ? L(lang, 'Today', 'আজ') : date.slice(5)}</span>
              {c && total > 0 ? (
                <div
                  className="flex h-6 flex-1 overflow-hidden rounded-lg bg-night-800/40"
                  role="img"
                  aria-label={`${date}: ${TIME_CATEGORIES.map(
                    (cat) =>
                      L(
                        lang,
                        `${cat.name.en} ${c.time[cat.id]}h`,
                        `${cat.name.bn} ${c.time[cat.id]}ঘ`,
                      ),
                  ).join(', ')}`}
                >
                  {TIME_CATEGORIES.map((cat) =>
                    c.time[cat.id] > 0 ? (
                      <div
                        key={cat.id}
                        style={{
                          width: `${(c.time[cat.id] / total) * 100}%`,
                          background: cat.color,
                        }}
                        title={L(
                          lang,
                          `${cat.name.en}: ${c.time[cat.id]}h`,
                          `${cat.name.bn}: ${c.time[cat.id]}ঘ`,
                        )}
                        className="flex items-center justify-center overflow-hidden text-[10px] font-bold text-[var(--chart-bar-ink)]"
                      >
                        {c.time[cat.id] / total >= 0.18 ? `${Math.round((c.time[cat.id] / total) * 100)}%` : ''}
                      </div>
                    ) : null,
                  )}
                </div>
              ) : (
                <div className="flex h-6 flex-1 items-center rounded-lg bg-night-800/50 px-2.5 text-xs text-mist-500">
                  {L(lang, 'no check-in', 'চেক-ইন নেই')}
                </div>
              )}
              <span className="w-12 shrink-0 text-right text-xs font-medium tabular-nums text-mist-400">
                {c ? L(lang, `${total}h`, `${total}ঘ`) : ''}
              </span>
            </div>
          );
        })}
      </div>
      <HowToRead
        lang={lang}
        en="Look for patterns, not perfect days: which colour grows on hard days? Is Intimacy often missing? Missing days are just missing — never counted as zero."
        bn="নিখুঁত দিন নয়, প্যাটার্ন খুঁজুন: কঠিন দিনে কোন রঙ বাড়ে? আন্তরিক সংযোগ কি প্রায়ই অনুপস্থিত? অনুপস্থিত দিন শুধু অনুপস্থিত — কখনো শূন্য ধরা হয় না।"
      />
    </Card>
  );
}

export function EgogramChart({
  checkins,
  lang,
}: {
  checkins: DailyCheckIn[];
  lang: Lang;
}) {
  const today = localDateKey();
  const rolling = rollingEgo(checkins, today);
  const sorted = [...checkins].sort((a, b) => a.date.localeCompare(b.date));
  const recent = sorted.slice(-14);
  return (
    <Card>
      <SectionTitle
        sub={L(
          lang,
          'Five inner voices. Bars are your 7-day average (0–4); dots are single days.',
          'পাঁচটি ভেতরের কণ্ঠ। বার হলো ৭ দিনের গড় (০–৪); বিন্দু হলো একেক দিন।',
        )}
      >
        {L(lang, 'Your egogram', 'আপনার ইগোগ্রাম')}
      </SectionTitle>
      {/* #280: plain-language legend — dots vs 7-day bars. */}
      <ul
        className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mist-500"
        aria-label={L(lang, 'Egogram legend', 'ইগোগ্রামের ব্যাখ্যা')}
      >
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-8 rounded-md bg-glow-500/60" />
          {L(lang, 'Bar = your 7-day average (0–4)', 'বার = আপনার ৭ দিনের গড় (০–৪)')}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-3 w-3 rounded-full bg-glow-500/60" />
          {L(
            lang,
            'Dot = one single day (bigger = that voice was more present)',
            'বিন্দু = একেকটি দিন (বড় বিন্দু = সেই কণ্ঠ বেশি উপস্থিত ছিল)',
          )}
        </li>
      </ul>
      {!rolling.ready ? (
        <p className="rounded-2xl bg-night-800/60 p-4 text-sm leading-relaxed text-mist-500">
          {L(
            lang,
            `Collecting gently: ${rolling.daysWithData} of 5 needed days so far. One day alone can mislead, so bars appear after 5 check-ins in a week. Your daily answers are saved below as dots.`,
            `ধীরে ধীরে জমছে: দরকারি ৫ দিনের মধ্যে ${rolling.daysWithData} দিন হয়েছে। একদিনের উত্তর ভুল পথে নিতে পারে, তাই সপ্তাহে ৫টি চেক-ইনের পর বার দেখা যাবে। আপনার দৈনিক উত্তর নিচে বিন্দু হিসেবে সংরক্ষিত আছে।`,
          )}
        </p>
      ) : (
        <div className="space-y-3">
          {EGO_STATES.map((s) => {
            const v = rolling.means[s.id];
            return (
              <div key={s.id} className="flex items-center gap-2.5">
                <span className="w-28 shrink-0 text-xs font-semibold text-mist-300">
                  {s.id} · {s.name[lang].replace(/\s*\(.*\)/, '')}
                </span>
                <div className="relative h-7 flex-1 overflow-hidden rounded-lg bg-night-800/55">
                  {[1, 2, 3].map((g) => (
                    <span key={g} aria-hidden="true" className="absolute inset-y-0 w-px bg-mist-500/20" style={{ left: `${g * 25}%` }} />
                  ))}
                  {typeof v === 'number' && (
                    <div
                      className="flex h-full items-center justify-end rounded-lg pr-2.5 text-xs font-bold tabular-nums text-[var(--chart-bar-ink)] transition-[width] duration-300"
                      style={{ width: `${Math.max(10, (v / 4) * 100)}%`, background: s.color }}
                    >
                      {v.toFixed(1)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <p className="text-xs text-mist-500">
            {L(
              lang,
              `Based on ${rolling.daysWithData} days. There is no ideal shape — notice which voice is loud, which is quiet, and whether you can reach each when needed.`,
              `${rolling.daysWithData} দিনের ভিত্তিতে। আদর্শ আকার বলে কিছু নেই — লক্ষ্য করুন কোন কণ্ঠ জোরে, কোনটা চুপ, আর প্রয়োজনে প্রতিটিকে পান কিনা।`,
            )}
          </p>
        </div>
      )}
      {recent.length > 0 && (
        <div className="mt-5">
          <p className="mb-2 text-xs font-semibold text-mist-500">
            {L(lang, 'Daily reflection dots (last 14 check-ins)', 'দৈনিক প্রতিফলন বিন্দু (শেষ ১৪টি চেক-ইন)')}
          </p>
          <table className="w-full table-fixed text-center text-xs text-mist-500">
            <thead>
              <tr>
                <th className="w-14 py-1 text-left font-semibold">{L(lang, 'Date', 'তারিখ')}</th>
                {EGO_STATES.map((s) => (
                  <th key={s.id} className="px-0.5 py-1 font-semibold">{s.id}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recent.map((c) => {
                const m = dailyEgoMeans(c);
                return (
                  <tr key={c.date} className="border-t border-night-800">
                    <td className="py-1.5 text-left text-[11px]">{c.date.slice(5)}</td>
                    {EGO_STATES.map((s) => (
                      <td key={s.id} className="px-0.5 py-1.5">
                        {typeof m[s.id] === 'number' ? (
                          <span
                            className="inline-block rounded-full"
                            style={{
                              width: 8 + (m[s.id] as number) * 4,
                              height: 8 + (m[s.id] as number) * 4,
                              background: s.color,
                            }}
                            title={`${s.id}: ${(m[s.id] as number).toFixed(1)}`}
                          />
                        ) : (
                          '·'
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <HowToRead
        lang={lang}
        en="Bigger dot/bar = that voice was more present. Compare with your own last week, never with other people. A loud Critical Parent with a quiet Nurturing Parent often means: be kinder to yourself this week."
        bn="বড় বিন্দু/বার মানে সেই কণ্ঠ বেশি উপস্থিত ছিল। অন্যের সঙ্গে নয়, নিজের গত সপ্তাহের সঙ্গে তুলনা করুন। সমালোচনাকারী কণ্ঠ জোরে আর যত্নশীল কণ্ঠ চুপ থাকলে প্রায়ই মানে: এই সপ্তাহে নিজের প্রতি সদয় হোন।"
      />
    </Card>
  );
}

export function CheckInTable({
  checkins,
  lang,
}: {
  checkins: DailyCheckIn[];
  lang: Lang;
}) {
  const sorted = [...checkins].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  if (!sorted.length) return null;
  return (
    <Card>
      <SectionTitle>{L(lang, 'Your check-ins', 'আপনার চেক-ইন')}</SectionTitle>
      <div className="sm:overflow-x-auto">
        <table className="responsive-data-table w-full text-left text-xs text-mist-500 sm:min-w-[640px]">
          <thead>
            <tr className="border-b border-night-800">
              <th scope="col" className="py-2 pr-2">{L(lang, 'Date', 'তারিখ')}</th>
              <th scope="col" className="py-2 pr-2">{L(lang, 'Sleep', 'ঘুম')}</th>
              {TIME_CATEGORIES.map((c) => (
                <th key={c.id} scope="col" className="py-2 pr-2">{c.name[lang]}</th>
              ))}
              <th scope="col" className="py-2 pr-2">{L(lang, 'Mood', 'মেজাজ')}</th>
              <th scope="col" className="py-2">{L(lang, 'Anxiety', 'উদ্বেগ')}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => (
              <tr key={c.date} className="sm:border-b sm:border-night-800/60">
                <td data-row-header="true" className="py-2 pr-2 font-semibold text-mist-300">
                  {c.date}
                  {isBackfilledCheckin(c) && (
                    <span className="ml-1.5 rounded-full bg-night-800 px-2 py-0.5 text-[10px] font-semibold text-mist-400">
                      {L(lang, 'logged later', 'পরে লেখা')}
                    </span>
                  )}
                </td>
                <td data-label={L(lang, 'Sleep', 'ঘুম')} className="py-2 pr-2">
                  {L(lang, `${c.sleepHours}h`, `${c.sleepHours}ঘ`)}
                </td>
                {TIME_CATEGORIES.map((cat) => (
                  <td key={cat.id} data-label={cat.name[lang]} className="py-2 pr-2">
                    {L(
                      lang,
                      `${c.time[cat.id] || 0}h`,
                      `${c.time[cat.id] || 0}ঘ`,
                    )}
                  </td>
                ))}
                <td data-label={L(lang, 'Mood', 'মেজাজ')} className="py-2 pr-2">{c.mood ?? '—'}</td>
                <td data-label={L(lang, 'Anxiety', 'উদ্বেগ')} className="py-2">{c.anxietyAvg ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <HowToRead
        lang={lang}
        en="The same data as the charts, in numbers. Useful before a doctor or counsellor visit — reports come in a later phase."
        bn="চার্টের একই তথ্য সংখ্যায়। ডাক্তার বা কাউন্সেলরের কাছে যাওয়ার আগে কাজে লাগে — প্রতিবেদন পরের ধাপে আসবে।"
      />
    </Card>
  );
}
