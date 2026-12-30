import { useEffect, useRef, useState } from 'react';
import { aggregate, egogramBarsReady, round1 } from './aggregate';
import { EgogramBars, StackedDays, TrendDots } from './charts';
import { TIME_MODES, type DailyCheckin, type Lang, type ReportPeriod, type TimeMode } from './types';
import { emptyAllData, filterAllData, hasAnyData, localizeThoughtNoteText, mean as meanNum, noteKeywords, topCounts, type AllReportData } from './allData';
import { classificationLabel, formatReportDate, dramaRoleLabel, labelCounts, moodLabel, practiceKindLabel, sleepQualityLabel, subkindLabel, techniqueLabel } from './labels';
import { symptomBn } from '../data/symptoms';
import { buildNarrative } from './summary';
import { unifyEpisodes } from './episodes';
import { episodePatterns } from './episodePatterns';
import { EpisodePatternPanel } from './EpisodePatternPanel';
import { downloadAllCsv } from './csv';
import { printReportWithFilename, reportExportBaseName } from './filename';
import { buildPreviousPeriodComparison } from './previousPeriod';
import { inReportWindow, reportWindow } from './window';
import './report.css';

export type ReportStatus = 'ready' | 'loading' | 'error' | 'guest';

const T = {
  en: { demo: 'DEMO — sample data, not a real user', title: 'Mental Health Self-Reflection Report',
    modes: { withdrawal: 'Withdrawal', rituals: 'Rituals', pastimes: 'Pastimes', activities: 'Activities', games: 'Games / mental loops', intimacy: 'Intimacy' } as Record<TimeMode, string>,
    ego: { CP: 'Critical Parent', NP: 'Nurturing Parent', A: 'Adult', FC: 'Free Child', AC: 'Adapted Child' },
    s: ['Overview', 'Patterns in your data', 'Gaps & missed days', 'Strengths & progress', 'Gentle next steps', 'Mood, anxiety & panic trend', 'Sleep', 'Time structuring (waking hours)', 'Egogram — ego-state energy', 'Panic analysis', 'Practice & exposure steps', 'Notes timeline (CBT, quick & other notes)', 'Drama Triangle practice', 'Sources — what is included and excluded', 'Notes & disclaimer'],
    logged: (a: number, b: number) => `Logged ${a} of ${b} days`,
    loggedLater: (a: number, b: number) => `${a} of the ${b} logged days were filled in later (marked “logged later”, counted for the day they describe)`, 
    disclaimer: 'This is a self-reflection tool, not a diagnosis or treatment. It cannot tell you what condition you have. If panic or anxiety is disrupting your life, please talk to a qualified mental-health professional. If you ever feel you may harm yourself or have worrying physical symptoms, call 999 first (free, 24/7). To talk to someone, Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply). Patterns show things that tend to go together in logged data — correlation is not proof. Missing days are shown as missing, never as zero.',
    collecting: 'Still collecting — egogram bars need at least 5 answered days so one day does not mislead.',
    print: 'Print / Save as PDF', csv: 'Download CSV (this period)',
    footer: 'Panic Support — self-reflection report · page ',
    loading: 'Loading your data… the report will appear when everything has arrived. Nothing partial is printed.',
    error: 'Your data could not be loaded, so no report was made. Please check your connection and try again — a partial report could mislead.',
    guestEmpty: 'You are browsing as a guest and there is no saved data on this device yet, so there is nothing honest to report. Add a check-in or a note and your report will grow from real data.',
    guestNote: 'Guest report: built only from data saved on this device.',
    emptyPeriod: 'No data was logged in this period, so there is no report to print. Try a longer period, or add a check-in — we never fill a report with sample or zero data.',
    chatDisclosure: 'Chat is included as message counts only. Chat content is never read into this report.',
    compareShow: 'Show previous-period comparison', compareHide: 'Hide previous-period comparison',
    compareTitle: 'Compared with the previous period',
    compareMeasure: 'Measure', comparePrevious: 'Previous period', compareCurrent: 'This period',
    compareCsv: 'CSV export stays this-period only; this comparison is not included in the CSV.',
    noData: 'No data for this section in this period.',
    exportReminderTitle: 'Before you export',
    exportReminder: (n: number) => `This export includes ${n} of your private notes. Anyone you share the file with will be able to read them. Export only if you are comfortable with that.`,
    exportCancel: 'Not now', exportConfirmPrint: 'Export with notes', exportConfirmCsv: 'Download with notes' },
  bn: { demo: 'ডেমো — নমুনা তথ্য, প্রকৃত ব্যবহারকারীর নয়', title: 'মানসিক স্বাস্থ্য আত্ম-পর্যবেক্ষণ প্রতিবেদন',
    modes: { withdrawal: 'সরে থাকা', rituals: 'রীতি/অভ্যাস', pastimes: 'হালকা আড্ডা', activities: 'কাজ/লক্ষ্য', games: 'মানসিক চক্র', intimacy: 'আন্তরিক সংযোগ' } as Record<TimeMode, string>,
    ego: { CP: 'সমালোচক অভিভাবক', NP: 'যত্নশীল অভিভাবক', A: 'প্রাপ্তবয়স্ক', FC: 'মুক্ত শিশু', AC: 'মানিয়ে চলা শিশু' },
    s: ['সারসংক্ষেপ', 'আপনার তথ্যের প্যাটার্ন', 'ফাঁক ও বাদ যাওয়া দিন', 'শক্তি ও অগ্রগতি', 'পরের ছোট পদক্ষেপ', 'মেজাজ, উদ্বেগ ও প্যানিকের ধারা', 'ঘুম', 'সময়-বিন্যাস (জেগে থাকা সময়)', 'ইগোগ্রাম — ইগো-স্টেটের শক্তি', 'প্যানিক বিশ্লেষণ', 'অনুশীলন ও এক্সপোজার ধাপ', 'নোটের ধারাবাহিকতা (CBT, ছোট নোট ও অন্যান্য)', 'Drama Triangle অনুশীলন', 'উৎস — কী আছে, কী নেই', 'নোট ও সতর্কবার্তা'],
    logged: (a: number, b: number) => `${b} দিনের মধ্যে ${a} দিন লগ করা হয়েছে`,
    loggedLater: (a: number, b: number) => `লগ করা ${b} দিনের মধ্যে ${a} দিন পরে পূরণ করা হয়েছে (“পরে লেখা” হিসেবে চিহ্নিত, যে দিনের কথা সেই দিনের হিসেবেই গণনা করা)`, 
    disclaimer: 'এটি আত্ম-পর্যবেক্ষণের একটি টুল, কোনো রোগ নির্ণয় বা চিকিৎসা নয়। এটি দিয়ে আপনার কোনো অসুখ আছে কি না তা জানা যাবে না। প্যানিক বা উদ্বেগ আপনার জীবন ব্যাহত করলে একজন যোগ্য মানসিক স্বাস্থ্য পেশাদারের সঙ্গে কথা বলুন। নিজের ক্ষতি করার চিন্তা এলে বা উদ্বেগজনক শারীরিক লক্ষণ থাকলে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কথা বলার জন্য কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। প্যাটার্ন মানে লগ করা তথ্যে একসঙ্গে যেতে দেখা যাওয়া — এটি প্রমাণ নয়। অনুপস্থিত দিন অনুপস্থিত হিসেবেই দেখানো হয়, শূন্য হিসেবে নয়।',
    collecting: 'তথ্য জমা হচ্ছে — ইগোগ্রাম বার দেখাতে অন্তত ৫ দিনের উত্তর লাগবে, যাতে এক দিনের তথ্য বিভ্রান্ত না করে।',
    print: 'প্রিন্ট / PDF হিসেবে সংরক্ষণ', csv: 'CSV ডাউনলোড (এই সময়ের)',
    footer: 'Panic Support — আত্ম-পর্যবেক্ষণ প্রতিবেদন · পৃষ্ঠা ',
    loading: 'আপনার তথ্য লোড হচ্ছে… সব তথ্য এলে প্রতিবেদন দেখা যাবে। আংশিক কিছু প্রিন্ট হয় না।',
    error: 'আপনার তথ্য লোড করা যায়নি, তাই প্রতিবেদন তৈরি হয়নি। সংযোগ দেখে আবার চেষ্টা করুন — আংশিক প্রতিবেদন বিভ্রান্ত করতে পারে।',
    guestEmpty: 'আপনি অতিথি হিসেবে আছেন এবং এই ডিভাইসে এখনো সংরক্ষিত তথ্য নেই, তাই সত্যি করে প্রতিবেদন দেওয়ার কিছু নেই। একটি চেক-ইন বা নোট যোগ করলে প্রতিবেদন প্রকৃত তথ্য থেকে গড়ে উঠবে।',
    guestNote: 'অতিথি প্রতিবেদন: শুধু এই ডিভাইসে সংরক্ষিত তথ্য থেকে তৈরি।',
    emptyPeriod: 'এই সময়ে কোনো তথ্য লগ হয়নি, তাই প্রিন্ট করার মতো প্রতিবেদন নেই। লম্বা সময় বেছে নিন, অথবা চেক-ইন যোগ করুন — আমরা কখনো নমুনা বা শূন্য তথ্য দিয়ে প্রতিবেদন ভরি না।',
    chatDisclosure: 'চ্যাট শুধু বার্তার সংখ্যা হিসেবে আছে। চ্যাটের বিষয়বস্তু এই প্রতিবেদনে কখনো পড়া হয় না।',
    compareShow: 'আগের সময়ের সঙ্গে তুলনা দেখান', compareHide: 'আগের সময়ের সঙ্গে তুলনা লুকান',
    compareTitle: 'আগের সময়ের সঙ্গে তুলনা',
    compareMeasure: 'পরিমাপ', comparePrevious: 'আগের সময়', compareCurrent: 'এই সময়',
    compareCsv: 'CSV রপ্তানি শুধু এই সময়ের জন্যই থাকে; এই তুলনা CSV-তে অন্তর্ভুক্ত নয়।',
    noData: 'এই সময়ে এই অংশের জন্য কোনো তথ্য নেই।',
    exportReminderTitle: 'রপ্তানির আগে একবার দেখে নিন',
    exportReminder: (n: number) => `এই রপ্তানিতে আপনার ${n}টি ব্যক্তিগত নোট থাকবে। যাকে ফাইলটি দেবেন, তিনি সেগুলো পড়তে পারবেন। আপনি স্বস্তি বোধ করলেই রপ্তানি করুন।`,
    exportCancel: 'এখন নয়', exportConfirmPrint: 'নোটসহ রপ্তানি করুন', exportConfirmCsv: 'নোটসহ ডাউনলোড করুন' },
};

function Sec({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const headingId = `report-sec-${n}`;
  return (<section className="report-section" aria-labelledby={headingId}><h2 id={headingId}>{n}. {title}</h2>{children}</section>);
}

const cssString = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r|\n/g, ' ');

const NOTE_LIST_CAP = 200;
const EPISODE_LIST_CAP = 100;

export function ReportView({ checkins, period, lang, demo = false, endDate, extra: extraAll, status = 'ready', errorMessage }: {
  checkins: DailyCheckin[]; period: ReportPeriod; lang: Lang; demo?: boolean; endDate?: string;
  extra?: AllReportData; status?: ReportStatus; errorMessage?: string;
}) {
  const t = T[lang];
  const bn = lang === 'bn';
  const [showComparison, setShowComparison] = useState(false);
  // #321: pending export awaiting the private-notes reminder.
  const [pendingExport, setPendingExport] = useState<'print' | 'csv' | null>(null);
  const cancelExportRef = useRef<HTMLButtonElement>(null);
  const exportOpenerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (pendingExport) cancelExportRef.current?.focus();
  }, [pendingExport]);
  const fd = (iso: string) => formatReportDate(iso, lang);
  // Loading/error: never render (or print) a partial report.
  if (status === 'loading' || status === 'error') {
    return (<div className="report-state no-print" role={status === 'error' ? 'alert' : 'status'} lang={bn ? 'bn' : 'en'}>
      <p>{status === 'loading' ? t.loading : (errorMessage ?? t.error)}</p>
    </div>);
  }
  // Calendar period ending today (or endDate): denominator is the full
  // window, so sparse logging is shown honestly, never hidden.
  const win = reportWindow(period, endDate);
  const { start, end, daysInPeriod } = win;
  const data = [...checkins]
    .filter((c) => inReportWindow(c.date, win))
    .sort((a, b) => a.date.localeCompare(b.date));
  const extra = filterAllData(extraAll ?? emptyAllData(), start, end);
  // Period-empty (or guest with nothing saved): honest empty state,
  // no zero-filled report and nothing printable.
  if (data.length === 0 && !hasAnyData(extra)) {
    return (<div className="report-state no-print" role="status" lang={bn ? 'bn' : 'en'}>
      <p>{status === 'guest' ? t.guestEmpty : t.emptyPeriod}</p>
      <p>{fd(start)} → {fd(end)}</p>
    </div>);
  }
  const d = aggregate(data, daysInPeriod, win);
  const notes = data.filter((c) => c.note);
  // Notes that will actually leave the device in this period's export:
  // CBT/quick/faith/reflection notes plus check-in notes with real text.
  const exportNoteCount =
    extra.notes.filter((n) => n.text.trim()).length +
    notes.filter((c) => c.note?.trim()).length;
  const runExport = (kind: 'print' | 'csv') => {
    if (kind === 'print') printReportWithFilename(reportExportBaseName({ period, start, end, lang }));
    else downloadAllCsv(checkins, extraAll ?? emptyAllData(), { period, endDate, lang });
  };
  const requestExport = (kind: 'print' | 'csv', opener: HTMLButtonElement) => {
    // Summary-only (no notes in period): export straight away, no reminder.
    if (exportNoteCount === 0) { runExport(kind); return; }
    exportOpenerRef.current = opener;
    setPendingExport(kind);
  };
  const closeExportReminder = () => {
    setPendingExport(null);
    exportOpenerRef.current?.focus();
  };
  const narrative = buildNarrative({ d, extra, daysInPeriod, checkins: data }, lang);
  const comparison = showComparison
    ? buildPreviousPeriodComparison(checkins, extraAll ?? emptyAllData(), win, lang)
    : null;
  const unified = unifyEpisodes(data, extra.trackerEpisodes);
  const sleepLogMean = meanNum(extra.sleepLogs.map((x) => x.hours));
  const qualityCounts = topCounts(extra.sleepLogs.map((x) => x.quality), 4);
  const moodCounts = topCounts(extra.moodLogs.map((x) => x.mood), 5);
  const keywords = noteKeywords(extra.notes);
  const practice = extra.practice ?? [];
  const games = extra.games ?? [];
  const exposure = extra.exposure ?? [];
  const chatDays = extra.chatDays ?? [];
  const chatTotal = chatDays.reduce((a, c) => a + c.user + c.assistant, 0);
  const kindLabel = (k: string, sub?: string) => {
    const base = ({ cbt: 'CBT', quick: bn ? 'ছোট নোট' : 'Quick note', faith: bn ? 'কৃতজ্ঞতা/বিশ্বাস নোট' : 'Faith/gratitude note', reflection: bn ? 'প্রতিফলন' : 'Reflection', checkin: bn ? 'চেক-ইন' : 'Check-in' } as Record<string, string>)[k] ?? k;
    return sub ? `${base} (${subkindLabel(sub, lang)})` : base;
  };
  const shownNotes = extra.notes.slice(-NOTE_LIST_CAP);
  const shownEpisodes = unified.all.slice(-EPISODE_LIST_CAP);
  // Print footer follows the settings language and carries date range + privacy note (#390).
  const footerPrefix = bn
    ? `${fd(start)} → ${fd(end)} · ব্যক্তিগত (চিকিৎসা পরামর্শ নয়) · Panic Support — `
    : `${fd(start)} → ${fd(end)} · Private (not medical advice) · Panic Support — `;
  const footerLabel = cssString(`${footerPrefix}${t.footer.replace(/^Panic Support — /, '')}`);
  const footerCss = `@media print{@page{@bottom-center{content:"${footerLabel}" counter(page) " / " counter(pages);font-size:8.5pt;color:#475569;font-family:"Noto Sans Bengali",system-ui,sans-serif}}}`;
  return (<article className="report" lang={bn ? 'bn' : 'en'} aria-labelledby="report-title">
    <style>{footerCss}</style>
    <header className="report-cover">
      {demo && <p className="demo-banner">{t.demo}</p>}
      <h1 id="report-title">{t.title}</h1>
      <p>{{ week: bn ? 'সাপ্তাহিক' : 'Weekly', month: bn ? 'মাসিক' : 'Monthly', year: bn ? 'বার্ষিক' : 'Yearly' }[period]} · {fd(start)} → {fd(end)} · {t.logged(d.daysLogged, d.daysInPeriod)}</p>
      {d.backfilledDays > 0 && <p>{t.loggedLater(d.backfilledDays, d.daysLogged)}</p>}
      {status === 'guest' && <p>{t.guestNote}</p>}
      <p className="disclaimer">{t.disclaimer}</p>
      <div className="no-print report-actions">
        <button type="button" onClick={(e) => requestExport('print', e.currentTarget)}>{t.print}</button>
        <button type="button" onClick={(e) => requestExport('csv', e.currentTarget)}>{t.csv}</button>
        <button type="button" aria-pressed={showComparison} onClick={() => setShowComparison((v) => !v)}>{showComparison ? t.compareHide : t.compareShow}</button>
      </div>
    </header>

    {pendingExport && (
      <div className="no-print report-export-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeExportReminder(); }}>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="report-export-reminder-title"
          aria-describedby="report-export-reminder-body"
          className="report-export-dialog"
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); closeExportReminder(); }
            if (e.key === 'Tab') {
              const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button');
              const first = buttons[0]; const last = buttons[buttons.length - 1];
              if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
              else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
          }}
        >
          <h2 id="report-export-reminder-title">{t.exportReminderTitle}</h2>
          <p id="report-export-reminder-body">{t.exportReminder(exportNoteCount)}</p>
          <div className="report-export-actions">
            <button type="button" ref={cancelExportRef} onClick={closeExportReminder}>{t.exportCancel}</button>
            <button
              type="button"
              onClick={() => { const kind = pendingExport; setPendingExport(null); runExport(kind); }}
            >
              {pendingExport === 'print' ? t.exportConfirmPrint : t.exportConfirmCsv}
            </button>
          </div>
        </div>
      </div>
    )}
    <Sec n={1} title={t.s[0]}>{narrative.overview.map((para, i) => <p key={i}>{para}</p>)}</Sec>
    <Sec n={2} title={t.s[1]}>{narrative.patterns.map((para, i) => <p key={i} className="pattern-card">{para}</p>)}</Sec>
    <Sec n={3} title={t.s[2]}>{narrative.gaps.map((para, i) => <p key={i}>{para}</p>)}</Sec>
    <Sec n={4} title={t.s[3]}>{narrative.strengths.map((para, i) => <p key={i}>{para}</p>)}</Sec>
    <Sec n={5} title={t.s[4]}>{narrative.nextSteps.map((para, i) => <p key={i}>{para}</p>)}</Sec>
    {comparison && (
      <section className="report-section" aria-labelledby="report-previous-period">
        <h2 id="report-previous-period">{t.compareTitle}</h2>
        <p>{fd(comparison.previous.window.start)} → {fd(comparison.previous.window.end)} · {fd(start)} → {fd(end)}</p>
        {comparison.narrative.map((para, i) => <p key={i}>{para}</p>)}
        <table>
          <thead><tr><th scope="col">{t.compareMeasure}</th><th scope="col">{t.comparePrevious}</th><th scope="col">{t.compareCurrent}</th></tr></thead>
          <tbody>
            {comparison.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                {row.shown ? (
                  <>
                    <td data-label={t.comparePrevious}>{row.previous}</td>
                    <td data-label={t.compareCurrent}>{row.current}</td>
                  </>
                ) : (
                  <td data-label={t.compareTitle} colSpan={2}>{row.reason}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p>{t.compareCsv}</p>
      </section>
    )}

    <Sec n={6} title={t.s[5]}>
      <p>{bn ? 'মেজাজ' : 'Mood'} {round1(d.moodMean) ?? '–'}/10 · {bn ? 'উদ্বেগ' : 'Anxiety'} {round1(d.anxietyMean) ?? '–'}/10 · {bn ? 'প্যানিক' : 'Panic'} {unified.panic.length} ({unified.panicDays} {bn ? 'দিন' : 'days'}) · {bn ? 'ঘুম' : 'Sleep'} {round1(d.sleepMean ?? sleepLogMean) ?? '–'}{bn ? ' ঘণ্টা' : 'h'}</p>
      {d.bestDay && d.worstDay
        ? <p>{bn ? 'সেরা দিন' : 'Best'}: {fd(d.bestDay.date)} ({d.bestDay.mood}) · {bn ? 'কঠিন দিন' : 'Hardest'}: {fd(d.worstDay.date)} ({d.worstDay.mood})</p>
        : <p>{t.noData}</p>}
      <TrendDots data={data} window={win} pick={(c) => c.anxietyAvg} color="#d97757" label={bn ? 'উদ্বেগ' : 'Anxiety'} lang={lang} />
      <TrendDots data={data} window={win} pick={(c) => c.mood} color="#2f7f76" label={bn ? 'মেজাজ' : 'Mood'} lang={lang} />
      {moodCounts.length ? <p>{bn ? 'মেজাজের লগ' : 'Mood logs'}: {labelCounts(moodCounts, (k) => moodLabel(k, lang)).map(([k, v]) => `${k} (${v})`).join(', ')}</p> : null}
    </Sec>

    <Sec n={7} title={t.s[6]}>
      <p>{bn
        ? `গড় ঘুম ${round1(d.sleepMean ?? sleepLogMean) ?? '–'} ঘণ্টা (${d.sleepDays} দিনের চেক-ইন, ${extra.sleepLogs.length}টি ঘুমের লগ)। ঘুম আলাদাভাবে রাখা হয় — এটি সরে থাকা (Withdrawal) নয়। অসম্পূর্ণ ডিফল্ট (৭ ঘণ্টা) প্রকৃত ঘুম হিসেবে গোনা হয় না।`
        : `Average sleep ${round1(d.sleepMean ?? sleepLogMean) ?? '–'} hours (${d.sleepDays} check-in days, ${extra.sleepLogs.length} sleep-log entries). Sleep is tracked separately — it is not Withdrawal. An untouched 7-hour default is not counted as real sleep.`}</p>
      {qualityCounts.length || d.sleepQualityMean != null
        ? <table>
            <caption className="report-sr-only">{bn ? 'ঘুমের মানের সারসংক্ষেপ' : 'Sleep quality summary'}</caption>
            <thead><tr><th scope="col">{bn ? 'বিভাগ' : 'Measure'}</th><th scope="col">{bn ? 'মান' : 'Value'}</th></tr></thead>
            <tbody>
              {qualityCounts.map(([k, v]) => <tr key={k}><th scope="row">{bn ? 'ঘুমের মান' : 'Sleep quality'}: {sleepQualityLabel(k, lang)}</th><td data-label={bn ? 'মান' : 'Value'}>{v} {bn ? 'বার' : 'times'}</td></tr>)}
              {d.sleepQualityMean != null && <tr><th scope="row">{bn ? 'ঘুমের মান (চেক-ইন গড়)' : 'Sleep quality (check-in average)'}</th><td data-label={bn ? 'মান' : 'Value'}>{round1(d.sleepQualityMean)}/10 ({d.sleepQualityDays} {bn ? 'দিন' : 'days'})</td></tr>}
            </tbody>
          </table>
        : <p>{bn ? 'ঘুমের মান লগ হয়নি এই সময়ে।' : 'Sleep quality was not logged this period.'}</p>}
      <TrendDots data={data} window={win} pick={(c) => c.sleepHours} color="#7fb3c8" label={bn ? 'ঘুম (ঘণ্টা)' : 'Sleep hours'} unit={bn ? ' ঘণ্টা' : 'h'} lang={lang} />
    </Sec>

    <Sec n={8} title={t.s[7]}>
      {d.timeDays > 0 ? <>
        <StackedDays data={data} labels={t.modes} lang={lang} />
        <table>
          <caption className="report-sr-only">{bn ? 'সময়-বিন্যাসের দৈনিক গড়' : 'Average daily time structuring'}</caption>
          <thead><tr><th scope="col">{bn ? 'ধরন' : 'Mode'}</th><th scope="col">{bn ? 'দৈনিক গড়' : 'Daily average'}</th><th scope="col">{bn ? 'শতাংশ' : 'Share of waking hours'}</th></tr></thead>
          <tbody>{TIME_MODES.map((m) => <tr key={m}><th scope="row">{t.modes[m]}</th><td data-label={bn ? 'দৈনিক গড়' : 'Daily average'}>{round1(d.timeAvgHours[m]) ?? '–'}{bn ? ' ঘণ্টা' : 'h'}/{bn ? 'দিন' : 'day'}</td><td data-label={bn ? 'শতাংশ' : 'Share of waking hours'}>{round1(d.timePct[m]) ?? '–'}% {bn ? 'জেগে থাকা সময়' : 'waking'}</td></tr>)}</tbody>
        </table>
        <p>{bn ? `${d.timeDays} দিনের সময়-বিন্যাস থেকে গড়; সব-শূন্য (অসম্পূর্ণ) দিন বাদ দেওয়া হয়েছে।` : `Averages from ${d.timeDays} days with a time split; all-zero (unfilled) days are excluded.`}</p>
      </> : <p>{t.noData}</p>}
    </Sec>

    <Sec n={9} title={t.s[8]}>{egogramBarsReady(d) ? <EgogramBars means={Object.fromEntries(Object.entries(d.egogramMean).map(([k, v]) => [k, (d.egogramStateDays[k as keyof typeof d.egogramStateDays] ?? 0) >= 5 ? v : null]))} labels={t.ego} lang={lang} /> : <p>{t.collecting}</p>}
      <p>{bn ? 'আজকের ইগো-স্টেটের শক্তি, স্বাধীন ০–৪ গড় — আদর্শ প্রোফাইল নেই; নমনীয়ভাবে ব্যবহার করতে পারাই সুস্থতা।' : "Today's ego-state energy, independent 0–4 means — no ideal profile; flexible access is health."}</p></Sec>

    <Sec n={10} title={t.s[9]}>
      <p>{bn ? 'প্যানিক এপিসোড' : 'Panic episodes'}: {unified.panic.length}
        {unified.unsure.length ? ` · ${bn ? 'নিশ্চিত নয়' : 'unsure'}: ${unified.unsure.length} (${bn ? 'প্যানিক হিসেবে গোনা হয়নি' : 'not counted as panic'})` : ''}
        {unified.notPanic.length ? ` · ${bn ? 'প্যানিক নয়' : 'not panic'}: ${unified.notPanic.length}` : ''}
        {unified.duplicatesMerged ? ` · ${bn ? 'ডুপ্লিকেট মিলিয়ে গোনা' : 'duplicates merged'}: ${unified.duplicatesMerged}` : ''}.
        {' '}{bn ? 'জায়গা' : 'Places'}: {d.topPlaces.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}.
        {' '}{bn ? 'অনুভূতি' : 'Sensations'}: {d.topSensations.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}.
        {' '}{bn ? 'যা সাহায্য করেছে' : 'Helped'}: {d.topHelped.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}.
        {' '}{bn ? 'এড়িয়ে চলার দিন' : 'Avoidance days'}: {d.avoidanceDays}
        {d.approachDays != null
          ? `, ${bn ? 'এগিয়ে যাওয়ার দিন' : 'approach days'}: ${d.approachDays}`
          : `, ${bn ? 'approach চেক-ইনে আলাদা করে লগ হয় না — এক্সপোজার চেষ্টা দেখুন' : 'approach is not logged separately in check-ins — see exposure attempts'}`}.</p>
      <p>{bn ? 'এপিসোড ট্র্যাকার' : 'Episode tracker'}: {extra.trackerEpisodes.length} {bn ? 'এন্ট্রি' : 'entries'}
        {extra.trackerEpisodes.length ? ` · ${bn ? 'লক্ষণ' : 'symptoms'}: ${labelCounts(topCounts(extra.trackerEpisodes.filter((e) => e.classification === 'yes').flatMap((e) => e.symptoms)), (k) => (bn ? symptomBn(k) : k)).map(([k, v]) => `${k} (${v})`).join(', ') || '–'}` : ''}</p>
      <EpisodePatternPanel
        patterns={episodePatterns(
          unified.all.map((e) => ({
            date: e.date, hour: e.hour, classification: e.classification,
            intensity: e.intensity, minutesToNormal: e.minutesToNormal,
            context: e.context, place: e.place, symptoms: e.symptoms,
            whatHelped: e.whatHelped,
          })),
          { start, end, loggedDates: data.map((c) => c.date) },
        )}
        lang={lang}
        period={period === 'year' ? 'period' : period}
        symptomLabel={(x) => (bn ? symptomBn(x) : x)}
      />
      {shownEpisodes.length
        ? <table>
            <caption className="report-sr-only">{bn ? 'প্যানিক ও সম্পর্কিত এপিসোডের তালিকা' : 'Logged episodes summary'}</caption>
            <thead><tr><th scope="col">{bn ? 'তারিখ' : 'Date'}</th><th scope="col">{bn ? 'ধরন' : 'Class'}</th><th scope="col">{bn ? 'তীব্রতা' : 'Intensity'}</th><th scope="col">{bn ? 'লক্ষণ / প্রসঙ্গ' : 'Symptoms / context'}</th><th scope="col">{bn ? 'পরে' : 'Afterwards'}</th></tr></thead>
            <tbody>{shownEpisodes.map((e, i) => <tr key={i}><th scope="row">{fd(e.date)}</th><td data-label={bn ? 'ধরন' : 'Class'}>{classificationLabel(e.classification, lang)}</td><td data-label={bn ? 'তীব্রতা' : 'Intensity'}>{e.intensity ?? '–'}/10</td>
              <td data-label={bn ? 'লক্ষণ / প্রসঙ্গ' : 'Symptoms / context'}>{[...e.symptoms.map((x) => (bn ? symptomBn(x) : x)), e.context].filter(Boolean).join(', ') || '–'}{e.whatHelped ? ` · ${bn ? 'সাহায্য করেছে' : 'helped'}: ${e.whatHelped}` : ''}</td>
              <td data-label={bn ? 'পরে' : 'Afterwards'}>{e.afterwards || '–'}{e.minutesToNormal != null ? ` · ${e.minutesToNormal} ${bn ? 'মিনিট' : 'min'}` : ''}</td></tr>)}</tbody>
          </table>
        : <p>{t.noData}</p>}
      {unified.all.length > shownEpisodes.length && <p>{bn ? `সর্বশেষ ${shownEpisodes.length}টি দেখানো হয়েছে, মোট ${unified.all.length}টির মধ্যে।` : `Showing the latest ${shownEpisodes.length} of ${unified.all.length} episodes.`}</p>}
    </Sec>

    <Sec n={11} title={t.s[10]}>
      {practice.length
        ? <><p>{practice.length} {bn ? 'অনুশীলন সেশন' : 'practice sessions'} · {practice.reduce((a, p) => a + (p.minutes ?? 0), 0)} {bn ? 'মিনিট মোট' : 'minutes total'} · {labelCounts(topCounts(practice.map((p) => p.kind)), (k) => practiceKindLabel(k, lang)).map(([k, v]) => `${k} (${v})`).join(', ')}</p>
          <table>
            <caption className="report-sr-only">{bn ? 'অনুশীলনের কৌশল অনুযায়ী সংখ্যা' : 'Practice sessions by technique'}</caption>
            <thead><tr><th scope="col">{bn ? 'কৌশল' : 'Technique'}</th><th scope="col">{bn ? 'বার' : 'Sessions'}</th></tr></thead>
            <tbody>{topCounts(practice.map((p) => p.techniqueId), 8).map(([k, v]) => <tr key={k}><th scope="row">{techniqueLabel(k, lang)}</th><td data-label={bn ? 'বার' : 'Sessions'}>{v}×</td></tr>)}</tbody>
          </table></>
        : <p>{bn ? 'এই সময়ে কোনো অনুশীলন সেশন লগ হয়নি।' : 'No practice sessions logged this period.'}</p>}
      {games.length
        ? <p>{bn ? 'শান্ত করার খেলা' : 'Calm games'}: {games.length} {bn ? 'সেশন' : 'sessions'} · {labelCounts(topCounts(games.map((g) => g.gameId)), (k) => techniqueLabel(k, lang)).map(([k, v]) => `${k} (${v})`).join(', ')}</p>
        : null}
      {exposure.length
        ? <table>
            <caption className="report-sr-only">{bn ? 'এক্সপোজার ধাপ ও চেষ্টা' : 'Exposure ladder steps and attempts'}</caption>
            <thead><tr><th scope="col">{bn ? 'এক্সপোজার ধাপ' : 'Exposure step'}</th><th scope="col">{bn ? 'প্রত্যাশিত ভয়' : 'Expected fear'}</th><th scope="col">{bn ? 'এই সময়ে চেষ্টা' : 'Attempts this period'}</th><th scope="col">{bn ? 'শেষ চেষ্টা (আগে → পরে)' : 'Last attempt (before → after)'}</th></tr></thead>
            <tbody>{exposure.map((s, i) => { const last = s.attempts[s.attempts.length - 1]; return <tr key={i}><th scope="row">{s.title}</th><td data-label={bn ? 'প্রত্যাশিত ভয়' : 'Expected fear'}>{s.fear}/10</td><td data-label={bn ? 'এই সময়ে চেষ্টা' : 'Attempts this period'}>{s.attempts.length}{s.attemptsTotal !== s.attempts.length ? ` (${bn ? 'মোট' : 'total'} ${s.attemptsTotal})` : ''}</td><td data-label={bn ? 'শেষ চেষ্টা (আগে → পরে)' : 'Last attempt (before → after)'}>{last ? `${fd(last.date)}: ${last.before} → ${last.after}` : '–'}</td></tr>; })}</tbody>
          </table>
        : <p>{bn ? 'কোনো এক্সপোজার ধাপ নেই।' : 'No exposure-ladder steps.'}</p>}
    </Sec>

    <Sec n={12} title={t.s[11]}>
      {keywords.length ? <p>{bn ? 'বারবার আসা শব্দ (শুধু হিসাব)' : 'Repeated words (counts only)'}: {keywords.map(([k, v]) => `"${k}" (${v})`).join(', ')}</p> : null}
      {shownNotes.length || notes.length ? (
        <ol className="report-list">
          {[
            ...shownNotes.map((n) => ({ date: n.date, key: `n-${n.date}-${n.kind}-${n.text.slice(0, 24)}`, node: <p><strong>{fd(n.date)} · {kindLabel(n.kind, n.subkind)}</strong>{n.feelings?.length ? ` · ${n.feelings.join(', ')}` : ''}{n.intensity != null ? ` · ${n.intensity}/10` : ''}{n.thoughtTags?.length ? ` · ${bn ? 'ট্যাগ' : 'tags'}: ${n.thoughtTags.join(', ')}` : ''}{n.behaviors?.length ? ` · ${bn ? 'আচরণ' : 'behaviours'}: ${n.behaviors.join(', ')}` : ''}<br />{n.kind === 'cbt' || n.kind === 'quick' ? localizeThoughtNoteText(n.text, lang) : n.text}</p> })),
            ...notes.map((c) => ({ date: c.date, key: `c-${c.date}`, node: <p><strong>{fd(c.date)} · {bn ? 'চেক-ইন' : 'Check-in'}</strong><br />{c.note}</p> })),
          ].sort((a, b) => a.date.localeCompare(b.date)).map((x) => <li key={x.key}>{x.node}</li>)}
        </ol>
      ) : <p>{bn ? 'এই সময়ে কোনো নোট নেই।' : 'No notes in this period.'}</p>}
      {extra.notes.length > shownNotes.length && <p>{bn ? `সর্বশেষ ${shownNotes.length}টি নোট দেখানো হয়েছে, মোট ${extra.notes.length}টির মধ্যে; হিসাব ও থিমে সব নোটই আছে।` : `Showing the latest ${shownNotes.length} of ${extra.notes.length} notes; counts and themes include all of them.`}</p>}
    </Sec>

    <Sec n={13} title={t.s[12]}>
      {extra.drama.length ? <><p>{extra.drama.length} {bn ? 'অনুশীলন' : 'practices'} · {extra.drama.filter((x) => x.exited).length} {bn ? 'বার প্রাপ্তবয়স্ক সাড়ায় বেরিয়ে এসেছেন' : 'Adult exits'} · {bn ? 'ভূমিকা' : 'roles'}: {labelCounts(topCounts(extra.drama.map((x) => x.enteredAs)), (k) => dramaRoleLabel(k, lang)).map(([k, v]) => `${k} (${v})`).join(', ')}</p>
      <ul className="report-list">{extra.drama.map((x, i) => <li key={i}><p>{fd(x.date)} · {dramaRoleLabel(x.enteredAs, lang)} → {x.path.map((r) => dramaRoleLabel(r, lang)).join(' → ')}{x.exited ? (bn ? ' · বেরিয়ে এসেছেন ✓' : ' · exit ✓') : ''}{x.trigger ? ` · ${x.trigger}` : ''}</p></li>)}</ul></> : <p>{bn ? 'এই সময়ে Drama Triangle অনুশীলন নেই।' : 'No Drama Triangle practice in this period.'}</p>}
    </Sec>

    <Sec n={14} title={t.s[13]}>
      <div className="sources-box">
        <p>{bn ? 'উৎস' : 'Sources'}: {bn ? 'চেক-ইন' : 'check-ins'} {d.daysLogged}/{daysInPeriod} · CBT {extra.notes.filter((x) => x.kind === 'cbt').length} · {bn ? 'ছোট নোট' : 'quick'} {extra.notes.filter((x) => x.kind === 'quick').length} · {bn ? 'অন্যান্য নোট' : 'other notes'} {extra.notes.filter((x) => x.kind !== 'cbt' && x.kind !== 'quick').length} · {bn ? 'ট্র্যাকার এপিসোড' : 'tracker episodes'} {extra.trackerEpisodes.length} · {bn ? 'ঘুম লগ' : 'sleep logs'} {extra.sleepLogs.length} · {bn ? 'মেজাজ লগ' : 'mood logs'} {extra.moodLogs.length} · Drama {extra.drama.length} · {bn ? 'অনুশীলন' : 'practice'} {practice.length} · {bn ? 'শান্ত করার খেলা' : 'calm games'} {games.length} · {bn ? 'এক্সপোজার ধাপ' : 'exposure steps'} {exposure.length} · {bn ? 'চ্যাট বার্তা (শুধু সংখ্যা)' : 'chat messages (count only)'} {chatTotal}</p>
        <p>{t.chatDisclosure}</p>
        <p>{bn
          ? `বাদ দেওয়া হয়েছে: এই সময়ের বাইরের তথ্য; অসম্পূর্ণ ডিফল্ট (ঘুম ৭ ঘণ্টা / সব-শূন্য সময়) প্রকৃত তথ্য হিসেবে গোনা হয়নি; "নিশ্চিত নয়"/"প্যানিক নয়" এপিসোড প্যানিক হিসেবে গোনা হয়নি; একই এপিসোডের ডুপ্লিকেট রেকর্ড একবার গোনা হয়েছে (${unified.duplicatesMerged}টি মিলানো হয়েছে)। কোনো একক স্কোর বা স্ট্রিক নেই।`
          : `Excluded: data outside this period; unfilled defaults (7-hour sleep / all-zero time) are not counted as real data; "unsure"/"not panic" episodes are not counted as panic; duplicate records of the same episode are counted once (${unified.duplicatesMerged} merged). There is no single score and no streak.`}</p>
      </div>
    </Sec>

    <Sec n={15} title={t.s[14]}><p className="disclaimer">{t.disclaimer}</p></Sec>
  </article>);
}
