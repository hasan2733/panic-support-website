/**
 * Daily Check-in (Phase 1): Time Structuring + Egogram + mood/anxiety +
 * panic fields, with Learn/context for first-time users and diagrams.
 * Local-first for guests; Firestore sync (dailyCheckins/{date}) when signed in.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { useLanguage } from '../i18n/LanguageContext';
import {
  EGO_STATES,
  EXAMPLE_DAY,
  GLOSSARY,
  LEARN_INTRO,
  SCALE_LABELS,
  TIME_CATEGORIES,
  adjustTime,
  checkinLearnedKey,
  checkinStorageKey,
  egogramItemsForDate,
  emptyTime,
  lastSevenCount,
  localDateKey,
  rescaleTime,
  shiftDateKey,
  timeTotal,
  wakingHours,
  type DailyCheckIn as CheckIn,
  type Lang,
  type PanicFields,
  type TimeCategoryId,
} from '../lib/checkin';
import { CheckInTable, EgogramChart, TimeStackedBars } from './CheckInCharts';
import { ReportView } from '../report/ReportView';
import { toReportCheckins } from '../report/adapter';
import { downloadAllCsv } from '../report/csv';
import { buildAllData, hasAnyData } from '../report/allData';
import { loadReflections } from '../lib/dramaTriangle';
import type { Episode, FaithNote, MoodLog, Reflection, SleepLog, ThoughtRecord } from '../types';
import type { ReportPeriod } from '../report/types';
import { Card, PageHeader, PrimaryButton, Screen, SectionTitle } from './ui';

const L = (lang: Lang, en: string, bn: string) => (lang === 'bn' ? bn : en);
function loadLocal(uid: string | null): CheckIn[] {
  try {
    // Legacy unscoped key (pre-release) is removed, never merged into an account.
    localStorage.removeItem('psw_daily_checkins');
    localStorage.removeItem('psw_checkin_learned');
    const raw = localStorage.getItem(checkinStorageKey(uid));
    const parsed = raw ? (JSON.parse(raw) as CheckIn[]) : [];
    return Array.isArray(parsed) ? parsed.filter((c) => c && typeof c.date === 'string') : [];
  } catch {
    return [];
  }
}

const emptyPanic = (): PanicFields => ({
  hadEpisode: false, caffeine: '', place: '', sensation: '',
  fearedThought: '', beliefPeak: null, beliefAfter: null,
  avoidance: '', whatHelped: '',
});

function blankCheckIn(date: string): CheckIn {
  return {
    date, sleepHours: 7, time: emptyTime(), followUps: {}, egogram: {},
    mood: null, anxietyAvg: null, anxietyPeak: null, anxietyNow: null,
    panic: emptyPanic(), note: '', createdAt: Date.now(), updatedAt: Date.now(),
  };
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
  const { items: cloudItems } = useCollection<CheckIn>(uid, 'dailyCheckins');
  // All existing user data for the report (account-scoped via uid collections).
  const { items: thoughtRecords } = useCollection<ThoughtRecord>(uid, 'thoughtRecords');
  const { items: trackerEpisodes } = useCollection<Episode>(uid, 'episodes');
  const { items: sleepLogs } = useCollection<SleepLog>(uid, 'sleepLogs');
  const { items: moodLogs } = useCollection<MoodLog>(uid, 'moodLogs');
  const { items: faithNotes } = useCollection<FaithNote>(uid, 'faithNotes');
  const { items: reflections } = useCollection<Reflection>(uid, 'reflections');
  const [dramaTick, setDramaTick] = useState(0);
  const [localItems, setLocalItems] = useState<CheckIn[]>(() => loadLocal(uid));
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const [tab, setTab] = useState<Tab>(() =>
    localStorage.getItem(checkinLearnedKey(uid)) ? 'checkin' : 'learn',
  );
  // Account switch / sign-out: reload only this scope's local data.
  useEffect(() => {
    setLocalItems(loadLocal(uid));
    setTab(localStorage.getItem(checkinLearnedKey(uid)) ? 'checkin' : 'learn');
  }, [uid]);
  const [draft, setDraft] = useState<CheckIn>(() => blankCheckIn(today));
  const [savedMsg, setSavedMsg] = useState('');
  const [showHelp, setShowHelp] = useState<string | null>(null);
  const [period, setPeriod] = useState<ReportPeriod>('week');
  useEffect(() => { setDramaTick((x) => x + 1); }, [uid, tab]);

  const checkins = useMemo(() => {
    const byDate = new Map<string, CheckIn>();
    localItems.forEach((c) => byDate.set(c.date, c));
    cloudItems.forEach((c) => {
      const cur = byDate.get(c.date);
      if (!cur || (c.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) byDate.set(c.date, c);
    });
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [localItems, cloudItems]);

  const extraData = useMemo(() => buildAllData({
    thoughtRecords, episodes: trackerEpisodes, sleepLogs, moodLogs, faithNotes, reflections,
    drama: loadReflections(undefined, uid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [thoughtRecords, trackerEpisodes, sleepLogs, moodLogs, faithNotes, reflections, uid, dramaTick]);
  const hasReportData = checkins.length > 0 || hasAnyData(extraData);

  useEffect(() => {
    const existing = checkins.find((c) => c.date === date);
    setDraft(existing ? { ...existing } : blankCheckIn(date));
    setSavedMsg('');
  }, [date]);

  const items = egogramItemsForDate(date);
  const waking = wakingHours(draft.sleepHours);
  const allocated = timeTotal(draft.time);
  const remaining = Math.round((waking - allocated) * 2) / 2;
  const weekCount = lastSevenCount(checkins, today);

  const patch = (p: Partial<CheckIn>) => setDraft((d) => ({ ...d, ...p }));

  async function save() {
    const now = Date.now();
    const followUps = { ...draft.followUps };
    if (draft.time.games < 2) delete followUps.games;
    if (draft.time.withdrawal < 2) delete followUps.withdrawal;
    if (draft.time.intimacy !== 0) delete followUps.intimacy;
    const entry: CheckIn = {
      ...draft,
      followUps,
      panic: draft.panic.hadEpisode ? draft.panic : emptyPanic(),
      createdAt: draft.createdAt || now,
      updatedAt: now,
    };
    const nextLocal = [
      ...localItems.filter((c) => c.date !== entry.date),
      entry,
    ].sort((a, b) => a.date.localeCompare(b.date));
    setLocalItems(nextLocal);
    try {
      localStorage.setItem(checkinStorageKey(uid), JSON.stringify(nextLocal));
    } catch {
      /* storage full/blocked: cloud save below may still work */
    }
    if (uid) {
      try {
        const { setUserDoc } = await import('../lib/db');
        await setUserDoc(uid, 'dailyCheckins', entry.date, entry);
      } catch {
        setSavedMsg(
          L(lang, 'Saved on this device. Cloud sync will retry later.',
            'এই ডিভাইসে সংরক্ষিত হয়েছে। ক্লাউড সিঙ্ক পরে আবার চেষ্টা হবে।'),
        );
        return;
      }
    }
    setSavedMsg(
      L(lang, 'Saved. Thank you for noticing your day — that itself helps.',
        'সংরক্ষিত হয়েছে। দিনটা লক্ষ্য করার জন্য ধন্যবাদ — এটাই সাহায্য করে।'),
    );
  }

  async function deleteEntry() {
    const nextLocal = localItems.filter((c) => c.date !== date);
    setLocalItems(nextLocal);
    try { localStorage.setItem(checkinStorageKey(uid), JSON.stringify(nextLocal)); } catch { /* ignore */ }
    if (uid) {
      try {
        const { deleteItem } = await import('../lib/db');
        await deleteItem(uid, 'dailyCheckins', date);
      } catch { /* local copy already gone; cloud retry on next delete */ }
    }
    setDraft(blankCheckIn(date));
    setSavedMsg(L(lang, 'This day was deleted.', 'এই দিনটি মুছে ফেলা হয়েছে।'));
  }

  const followUpFor = (id: TimeCategoryId) => {
    if (id === 'games' && draft.time.games >= 2)
      return {
        q: L(lang, 'When were the loops strongest?', 'চক্রটা কখন সবচেয়ে শক্ত ছিল?'),
        opts: [
          L(lang, 'Morning', 'সকালে'), L(lang, 'Class/work', 'ক্লাস/কাজে'),
          L(lang, 'Night', 'রাতে'), L(lang, "After someone's words", 'কারো কথার পর'),
        ],
      };
    if (id === 'withdrawal' && draft.time.withdrawal >= 2)
      return {
        q: L(lang, 'Was that recharge, or avoidance?', 'সেটা শক্তি ফেরানো ছিল, নাকি এড়ানো?'),
        opts: [
          L(lang, 'Recharge', 'শক্তি ফেরানো'), L(lang, 'Avoidance', 'এড়ানো'),
          L(lang, 'Mixed', 'মিশ্র'),
        ],
      };
    if (id === 'intimacy' && draft.time.intimacy === 0)
      return {
        q: L(lang, 'Did you talk openly with anyone today?', 'আজ কারো সঙ্গে খোলামেলা কথা হয়েছে?'),
        opts: [
          L(lang, 'Yes', 'হ্যাঁ'), L(lang, 'No', 'না'),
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
        <span className="text-sm font-bold text-glow-300">{value ?? '—'}/10</span>
      </div>
      {help && <p className="text-xs text-mist-500">{help}</p>}
      <input
        type="range" min={0} max={10} step={1} value={value ?? 0}
        onChange={(e) => set(Number(e.target.value))}
        className="w-full accent-teal-400" aria-label={label}
      />
    </div>
  );

  return (
    <Screen>
      <PageHeader
        kicker={L(lang, 'Daily check-in · 2 minutes', 'দৈনিক চেক-ইন · ২ মিনিট')}
        title={L(lang, 'How was your day, really?', 'আজকের দিনটা আসলে কেমন ছিল?')}
        sub={L(
          lang,
          'Split your waking time, answer 5 small questions, note mood and panic. Self-reflection only — not a diagnosis.',
          'জেগে থাকা সময় ভাগ করুন, ৫টি ছোট প্রশ্নের উত্তর দিন, মেজাজ ও প্যানিক লিখুন। আত্ম-পর্যবেক্ষণ মাত্র — রোগনির্ণয় নয়।',
        )}
      />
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
            key={id} type="button" role="tab" aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              tab === id ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-xs text-mist-500">
          {L(lang, `${weekCount} of last 7 days`, `শেষ ৭ দিনের ${weekCount} দিন`)} 🌱
        </span>
      </div>

      {tab === 'learn' && (
        <div className="space-y-5">
          {LEARN_INTRO.map((s) => (
            <Card key={s.title.en}>
              <SectionTitle>{s.title[lang]}</SectionTitle>
              <p className="text-sm leading-relaxed text-mist-500">{s.body[lang]}</p>
            </Card>
          ))}
          <Card>
            <SectionTitle sub={L(lang, 'Tap any card in the check-in for its example.', 'চেক-ইনে যেকোনো কার্ডে চাপ দিলে উদাহরণ পাবেন।')}>
              {L(lang, 'The six kinds of time', 'ছয় রকম সময়')}
            </SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              {TIME_CATEGORIES.map((c) => (
                <div key={c.id} className="rounded-2xl bg-night-800/60 p-4">
                  <p className="font-semibold text-mist-100">
                    <span className="mr-2 inline-block h-3 w-3 rounded-sm" style={{ background: c.color }} />
                    {c.name[lang]}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-mist-500">{c.plain[lang]}</p>
                  <p className="mt-2 text-sm italic text-mist-400">“{c.example[lang]}”</p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-mist-500">
              {EXAMPLE_DAY.label[lang]}: {L(lang, 'sleep', 'ঘুম')} {EXAMPLE_DAY.sleep}h ·{' '}
              {TIME_CATEGORIES.map((c) => `${c.name[lang]} ${EXAMPLE_DAY.time[c.id]}h`).join(' · ')}
            </p>
          </Card>
          <Card>
            <SectionTitle>{L(lang, 'The five inner voices', 'পাঁচটি ভেতরের কণ্ঠ')}</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2">
              {EGO_STATES.map((s) => (
                <div key={s.id} className="rounded-2xl bg-night-800/60 p-4">
                  <p className="font-semibold text-mist-100">
                    <span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: s.color }} />
                    {s.name[lang]}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-mist-500">{s.plain[lang]}</p>
                  <p className="mt-2 text-sm italic text-mist-400">{s.example[lang]}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <SectionTitle>{L(lang, 'Words we use', 'আমরা যে শব্দ ব্যবহার করি')}</SectionTitle>
            <dl className="space-y-3">
              {GLOSSARY.map((g) => (
                <div key={g.term.en}>
                  <dt className="text-sm font-semibold text-mist-100">{g.term[lang]}</dt>
                  <dd className="text-sm leading-relaxed text-mist-500">{g.def[lang]}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <SectionTitle>{L(lang, 'Practice & report', 'অনুশীলন ও প্রতিবেদন')}</SectionTitle>
            <p className="text-sm leading-relaxed text-mist-500">
              {L(lang, 'Practice the Drama Triangle roles in the Practice tab (Mind-game practice), and turn your saved check-ins into a weekly, monthly or yearly report you can print or save as PDF.',
                'Practice ট্যাবে Drama Triangle ভূমিকা অনুশীলন করুন (Mind-game practice), আর সংরক্ষিত চেক-ইন থেকে সাপ্তাহিক, মাসিক বা বার্ষিক প্রতিবেদন বানিয়ে প্রিন্ট বা PDF হিসেবে সংরক্ষণ করুন।')}
            </p>
            <button type="button" onClick={() => setTab('report')}
              className="mt-3 rounded-full bg-glow-500/25 px-4 py-2 text-sm font-semibold text-glow-300">
              {L(lang, 'Open my report', 'আমার প্রতিবেদন খুলুন')}
            </button>
          </Card>
          <PrimaryButton
            onClick={() => {
              localStorage.setItem(checkinLearnedKey(uid), '1');
              setTab('checkin');
            }}
          >
            {L(lang, 'I understand — start my check-in', 'বুঝেছি — চেক-ইন শুরু করি')}
          </PrimaryButton>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={L(lang, 'Report period', 'প্রতিবেদনের সময়কাল')}>
            {([['week', L(lang, 'Weekly', 'সাপ্তাহিক')], ['month', L(lang, 'Monthly', 'মাসিক')], ['year', L(lang, 'Yearly', 'বার্ষিক')]] as [ReportPeriod, string][]).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${period === id ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'}`}>
                {label}
              </button>
            ))}
            <button type="button" disabled={!hasReportData}
              onClick={() => downloadAllCsv(toReportCheckins(checkins), extraData)}
              className="ml-auto rounded-full bg-night-800 px-4 py-2 text-sm font-semibold text-mist-300 disabled:opacity-40">
              {L(lang, 'Download CSV', 'CSV ডাউনলোড')}
            </button>
          </div>
          {hasReportData ? (
            <ReportView checkins={toReportCheckins(checkins)} period={period} lang={lang} extra={extraData} />
          ) : (
            <Card>
              <p className="text-sm leading-relaxed text-mist-500">
                {L(lang, 'No saved data yet, so there is nothing honest to report. Your report uses check-ins, CBT and quick notes, episodes, sleep and mood logs — add any of those and it will grow from real data. We never fill it with sample data.',
                  'এখনো সংরক্ষিত তথ্য নেই, তাই সত্যি করে প্রতিবেদন দেওয়ার কিছু নেই। প্রতিবেদনে চেক-ইন, CBT ও quick নোট, এপিসোড, ঘুম ও মেজাজের লগ — সবই ব্যবহার হয়। আমরা কখনো নমুনা তথ্য ভরি না।')}
              </p>
              <button type="button" onClick={() => setTab('checkin')}
                className="mt-3 rounded-full bg-glow-500/25 px-4 py-2 text-sm font-semibold text-glow-300">
                {L(lang, 'Start check-in', 'চেক-ইন শুরু করুন')}
              </button>
            </Card>
          )}
        </div>
      )}

      {tab === 'charts' && (
        <div className="space-y-5">
          <TimeStackedBars checkins={checkins} lang={lang} />
          <EgogramChart checkins={checkins} lang={lang} />
          <CheckInTable checkins={checkins} lang={lang} />
          {!checkins.length && (
            <Card>
              <p className="text-sm text-mist-500">
                {L(lang, 'No check-ins yet. Your first one takes 2 minutes — patterns grow from there.',
                  'এখনো চেক-ইন নেই। প্রথমটা ২ মিনিট — সেখান থেকেই প্যাটার্ন গড়ে ওঠে।')}
              </p>
            </Card>
          )}
        </div>
      )}

      {tab === 'checkin' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {[today, shiftDateKey(today, -1)].map((d, i) => (
              <button
                key={d} type="button" onClick={() => setDate(d)}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${
                  date === d ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'
                }`}
              >
                {i === 0 ? L(lang, 'Today', 'আজ') : L(lang, 'Yesterday', 'গতকাল')} · {d}
              </button>
            ))}
          </div>

          <Card>
            <SectionTitle sub={L(lang, 'Sleep has its own log — here we split only waking time.', 'ঘুমের আলাদা লগ আছে — এখানে শুধু জেগে থাকা সময় ভাগ করি।')}>
              {L(lang, '1 · Where did your waking time go?', '১ · জেগে থাকা সময় কোথায় গেছে?')}
            </SectionTitle>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <label className="text-sm font-medium text-mist-300">
                {L(lang, 'Sleep last night (hours)', 'গত রাতে ঘুম (ঘণ্টা)')}
              </label>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="less sleep" className="h-9 w-9 rounded-full bg-night-800 text-mist-100"
                  onClick={() => {
                    const s = Math.max(0, draft.sleepHours - 0.5);
                    patch({ sleepHours: s, time: rescaleTime(draft.time, s) });
                  }}>−</button>
                <span className="w-14 text-center font-bold text-glow-300">{draft.sleepHours}h</span>
                <button type="button" aria-label="more sleep" className="h-9 w-9 rounded-full bg-night-800 text-mist-100"
                  onClick={() => {
                    const s = Math.min(16, draft.sleepHours + 0.5);
                    patch({ sleepHours: s, time: rescaleTime(draft.time, s) });
                  }}>+</button>
              </div>
              <span className="text-xs text-mist-500">
                {L(lang, `Waking ${waking}h · placed ${allocated}h · left ${remaining}h`,
                  `জেগে ${waking}ঘ · বসানো ${allocated}ঘ · বাকি ${remaining}ঘ`)}
              </span>
            </div>
            <div className="mb-4 flex h-4 overflow-hidden rounded-full bg-night-800" aria-hidden>
              {TIME_CATEGORIES.map((c) =>
                draft.time[c.id] > 0 ? (
                  <div key={c.id} style={{ width: `${(draft.time[c.id] / Math.max(1, waking)) * 100}%`, background: c.color }} />
                ) : null,
              )}
            </div>
            <div className="space-y-3">
              {TIME_CATEGORIES.map((c) => {
                const fu = followUpFor(c.id);
                return (
                  <div key={c.id} className="rounded-2xl bg-night-800/60 p-3">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color }} />
                      <button type="button" className="text-left text-sm font-semibold text-mist-100"
                        onClick={() => setShowHelp(showHelp === c.id ? null : c.id)}>
                        {c.name[lang]} <span className="text-glow-300">?</span>
                      </button>
                      <span className="ml-auto flex items-center gap-2">
                        <button type="button" aria-label={`less ${c.name.en}`} className="h-9 w-9 rounded-full bg-night-900 text-mist-100"
                          onClick={() => patch({ time: adjustTime(draft.time, c.id, -0.5, draft.sleepHours) })}>−</button>
                        <span className="w-12 text-center font-bold text-glow-300">{draft.time[c.id]}h</span>
                        <button type="button" aria-label={`more ${c.name.en}`} className="h-9 w-9 rounded-full bg-night-900 text-mist-100"
                          onClick={() => patch({ time: adjustTime(draft.time, c.id, 0.5, draft.sleepHours) })}>+</button>
                      </span>
                    </div>
                    {showHelp === c.id && (
                      <p className="mt-2 text-sm leading-relaxed text-mist-500">
                        {c.plain[lang]} <span className="italic">“{c.example[lang]}”</span>
                      </p>
                    )}
                    {fu && (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-mist-400">{fu.q}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {fu.opts.map((o) => (
                            <button key={o} type="button"
                              onClick={() => patch({ followUps: { ...draft.followUps, [c.id]: o } })}
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                                draft.followUps[c.id] === o ? 'bg-glow-500/30 text-mist-100' : 'bg-night-900 text-mist-500'
                              }`}>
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
            <SectionTitle sub={L(lang, 'About today only. There are no right answers, and no voice is good or bad.', 'শুধু আজকের বিষয়ে। সঠিক উত্তর নেই, কোনো কণ্ঠ ভালো বা খারাপ নয়।')}>
              {L(lang, '2 · Five small questions', '২ · পাঁচটি ছোট প্রশ্ন')}
            </SectionTitle>
            <div className="space-y-4">
              {items.map((item) => {
                const state = EGO_STATES.find((s) => s.id === item.state);
                const val = draft.egogram[item.id];
                return (
                  <div key={item.id}>
                    <p className="text-sm font-medium text-mist-100">
                      {item.text[lang]}{' '}
                      <button type="button" className="text-xs text-glow-300"
                        onClick={() => setShowHelp(showHelp === item.id ? null : item.id)}>
                        ({state?.id} ?)
                      </button>
                    </p>
                    {showHelp === item.id && state && (
                      <p className="mt-1 text-sm text-mist-500">{state.plain[lang]}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={item.text[lang]}>
                      {SCALE_LABELS.map((s, i) => (
                        <button key={s.en} type="button" role="radio" aria-checked={val === i}
                          onClick={() => patch({ egogram: { ...draft.egogram, [item.id]: i } })}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                            val === i ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'
                          }`}>
                          {i} · {s[lang]}
                        </button>
                      ))}
                      <button type="button"
                        onClick={() => patch({ egogram: { ...draft.egogram, [item.id]: null } })}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                          val === null ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-600'
                        }`}>
                        {L(lang, "Didn't come up today", 'আজ এই পরিস্থিতি আসেনি')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <SectionTitle>{L(lang, '3 · Mood, anxiety, panic', '৩ · মেজাজ, উদ্বেগ, প্যানিক')}</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              {sliderRow(L(lang, 'Mood today', 'আজকের মেজাজ'), draft.mood, (v) => patch({ mood: v }))}
              {sliderRow(L(lang, 'Anxiety — average', 'উদ্বেগ — গড়'), draft.anxietyAvg, (v) => patch({ anxietyAvg: v }))}
              {sliderRow(L(lang, 'Anxiety — peak', 'উদ্বেগ — সর্বোচ্চ'), draft.anxietyPeak, (v) => patch({ anxietyPeak: v }))}
              {sliderRow(L(lang, 'Anxiety — right now', 'উদ্বেগ — এখন'), draft.anxietyNow, (v) => patch({ anxietyNow: v }))}
            </div>
            <div className="mt-5">
              <p className="text-sm font-medium text-mist-300">
                {L(lang, 'Panic episode today?', 'আজ প্যানিক এপিসোড হয়েছে?')}
              </p>
              <div className="mt-2 flex gap-2">
                {[false, true].map((v) => (
                  <button key={String(v)} type="button"
                    onClick={() => patch({ panic: v ? { ...draft.panic, hadEpisode: true } : emptyPanic() })}
                    className={`rounded-full px-4 py-2 text-sm font-semibold ${
                      draft.panic.hadEpisode === v ? 'bg-glow-500/30 text-mist-100' : 'bg-night-800 text-mist-500'
                    }`}>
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
                    onChange={(e) => patch({ panic: { ...draft.panic, caffeine: e.target.value as PanicFields['caffeine'] } })}
                  >
                    <option value="">—</option>
                    <option value="none">{L(lang, 'None', 'নেই')}</option>
                    <option value="usual">{L(lang, 'Usual', 'সাধারণ')}</option>
                    <option value="more">{L(lang, 'More than usual', 'সাধারণের বেশি')}</option>
                  </select>
                </label>
                {(
                  [
                    ['place', L(lang, 'Where were you?', 'কোথায় ছিলেন?')],
                    ['sensation', L(lang, 'First sensation', 'প্রথম অনুভূতি')],
                    ['fearedThought', L(lang, 'Feared thought', 'ভয়ের ভাবনা')],
                    ['avoidance', L(lang, 'What did you avoid / escape?', 'কী এড়িয়েছেন / ছেড়ে এসেছেন?')],
                    ['whatHelped', L(lang, 'What helped?', 'কী সাহায্য করেছে?')],
                  ] as [keyof PanicFields, string][]
                ).map(([key, label]) => (
                  <label key={key} className="text-sm text-mist-300">
                    {label}
                    <input
                      className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                      value={String(draft.panic[key] ?? '')}
                      onChange={(e) => patch({ panic: { ...draft.panic, [key]: e.target.value } })}
                    />
                  </label>
                ))}
                {sliderRow(
                  L(lang, 'Belief in feared thought at peak %', 'চূড়ায় ভয়ের ভাবনায় বিশ্বাস %'),
                  draft.panic.beliefPeak === null ? null : Math.round(draft.panic.beliefPeak / 10),
                  (v) => patch({ panic: { ...draft.panic, beliefPeak: v * 10 } }),
                )}
                {sliderRow(
                  L(lang, 'Belief now, after %', 'এখন, পরে বিশ্বাস %'),
                  draft.panic.beliefAfter === null ? null : Math.round(draft.panic.beliefAfter / 10),
                  (v) => patch({ panic: { ...draft.panic, beliefAfter: v * 10 } }),
                )}
              </div>
            )}
            <label className="mt-4 block text-sm text-mist-300">
              {L(lang, 'One line about today (optional)', 'আজকের বিষয়ে এক লাইন (ঐচ্ছিক)')}
              <textarea
                className="mt-1 w-full rounded-xl bg-night-800 p-2.5 text-mist-100"
                rows={2} value={draft.note}
                onChange={(e) => patch({ note: e.target.value })}
              />
            </label>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton onClick={save}>
              {L(lang, 'Save check-in', 'চেক-ইন সংরক্ষণ করুন')}
            </PrimaryButton>
            {checkins.some((c) => c.date === date) && (
              <button type="button" onClick={deleteEntry}
                className="mt-3 ml-3 rounded-full bg-night-800 px-4 py-2 text-sm font-semibold text-red-300">
                {L(lang, 'Delete this day', 'এই দিনটি মুছুন')}
              </button>
            )}
            {savedMsg && <p className="text-sm text-glow-300" role="status">{savedMsg}</p>}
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
