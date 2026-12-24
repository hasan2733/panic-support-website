import { aggregate, egogramBarsReady, round1 } from './aggregate';
import { EgogramBars, StackedDays, TrendDots } from './charts';
import { cardText, patternCards } from './insights';
import { TIME_MODES, type DailyCheckin, type Lang, type ReportPeriod, type TimeMode } from './types';
import { emptyAllData, filterAllData, mean as meanNum, noteKeywords, topCounts, type AllReportData } from './allData';
import { buildSummary } from './summary';
import { inReportWindow, reportWindow } from './window';
import './report.css';

const T = {
  en: { demo: 'DEMO — sample data, not a real user', title: 'Mental Health Self-Reflection Report',
    modes: { withdrawal: 'Withdrawal', rituals: 'Rituals', pastimes: 'Pastimes', activities: 'Activities', games: 'Games / mental loops', intimacy: 'Intimacy' } as Record<TimeMode, string>,
    ego: { CP: 'Critical Parent', NP: 'Nurturing Parent', A: 'Adult', FC: 'Free Child', AC: 'Adapted Child' },
    s: ['Summary', 'Overview', 'Mood, anxiety & panic trend', 'Sleep', 'Time structuring (waking hours)', 'Egogram — ego-state energy', 'Panic analysis', 'Patterns in your data', 'What I notice / lackings', 'Next period — WOOP plan', 'Notes timeline (CBT, quick & other notes)', 'Drama Triangle practice', 'Notes & disclaimer'],
    logged: (a: number, b: number) => `Logged ${a} of ${b} days`,
    disclaimer: 'This is a self-reflection tool, not a diagnosis or treatment. It cannot tell you what condition you have. If panic or anxiety is disrupting your life, please talk to a qualified mental-health professional. If you ever feel you may harm yourself, contact local emergency services (999 in Bangladesh) or a crisis line immediately. Patterns show things that tend to go together in logged data — correlation is not proof. Missing days are shown as missing, never as zero.',
    collecting: 'Still collecting — egogram bars need at least 5 answered days so one day does not mislead.',
    noPatterns: 'Not enough data for pattern cards yet (need 14+ logged days). Descriptive sections above still count.',
    woop: 'Wish: one calmer week. Outcome: feel steadier in class. Obstacle: short sleep + mental loops. Plan (if–then): If it is 11pm, then phone goes away and lights dim. Max 3 small process actions, reviewed next report.',
    lackingsQ: 'Questions, not faults: Was genuine connection rare? Were mental loops long on short-sleep days? Did avoidance shrink any part of life this period?',
    print: 'Print / Save as PDF' },
  bn: { demo: 'ডেমো — নমুনা তথ্য, প্রকৃত ব্যবহারকারীর নয়', title: 'মানসিক স্বাস্থ্য আত্ম-পর্যবেক্ষণ প্রতিবেদন',
    modes: { withdrawal: 'সরে থাকা', rituals: 'রীতি/অভ্যাস', pastimes: 'হালকা আড্ডা', activities: 'কাজ/লক্ষ্য', games: 'মানসিক চক্র', intimacy: 'আন্তরিক সংযোগ' } as Record<TimeMode, string>,
    ego: { CP: 'সমালোচক অভিভাবক', NP: 'যত্নশীল অভিভাবক', A: 'প্রাপ্তবয়স্ক', FC: 'মুক্ত শিশু', AC: 'মানিয়ে চলা শিশু' },
    s: ['সারাংশ', 'সারসংক্ষেপ', 'মেজাজ, উদ্বেগ ও প্যানিকের ধারা', 'ঘুম', 'সময়-বিন্যাস (জেগে থাকা সময়)', 'ইগোগ্রাম — ইগো-স্টেটের শক্তি', 'প্যানিক বিশ্লেষণ', 'আপনার তথ্যের প্যাটার্ন', 'যা লক্ষ করছি / ঘাটতি', 'পরের সময় — WOOP পরিকল্পনা', 'নোটের ধারাবাহিকতা (CBT, quick ও অন্যান্য)', 'Drama Triangle অনুশীলন', 'নোট ও সতর্কবার্তা'],
    logged: (a: number, b: number) => `${b} দিনের মধ্যে ${a} দিন লগ করা হয়েছে`,
    disclaimer: 'এটি আত্ম-পর্যবেক্ষণের একটি টুল, কোনো রোগ নির্ণয় বা চিকিৎসা নয়। এটি দিয়ে আপনার কোনো অসুখ আছে কি না তা জানা যাবে না। প্যানিক বা উদ্বেগ আপনার জীবন ব্যাহত করলে একজন যোগ্য মানসিক স্বাস্থ্য পেশাদারের সঙ্গে কথা বলুন। নিজের ক্ষতি করার চিন্তা এলে সঙ্গে সঙ্গে জরুরি সেবা (বাংলাদেশে ৯৯৯) বা ক্রাইসিস লাইনে যোগাযোগ করুন। প্যাটার্ন মানে লগ করা তথ্যে একসঙ্গে যেতে দেখা যাওয়া — এটি প্রমাণ নয়। অনুপস্থিত দিন অনুপস্থিত হিসেবেই দেখানো হয়, শূন্য হিসেবে নয়।',
    collecting: 'তথ্য জমা হচ্ছে — ইগোগ্রাম বার দেখাতে অন্তত ৫ দিনের উত্তর লাগবে, যাতে এক দিনের তথ্য বিভ্রান্ত না করে।',
    noPatterns: 'প্যাটার্ন কার্ডের জন্য এখনো যথেষ্ট তথ্য নেই (১৪+ দিন লাগবে)। উপরের বর্ণনামূলক অংশগুলো তবুও কাজে লাগবে।',
    woop: 'ইচ্ছা: একটি শান্ত সপ্তাহ। ফল: ক্লাসে স্থির অনুভব। বাধা: কম ঘুম ও মানসিক চক্র। পরিকল্পনা (যদি–তবে): যদি রাত ১১টা বাজে, তবে ফোন দূরে রেখে আলো কমিয়ে দেব। সর্বোচ্চ ৩টি ছোট পদক্ষেপ, পরের প্রতিবেদনে পর্যালোচনা হবে।',
    lackingsQ: 'দোষ নয়, প্রশ্ন: আন্তরিক সংযোগ কি কম ছিল? কম ঘুমের দিনে মানসিক চক্র কি লম্বা ছিল? এড়িয়ে চলা কি জীবনের কোনো অংশ ছোট করে দিয়েছে?',
    print: 'প্রিন্ট / PDF হিসেবে সংরক্ষণ' },
};

function Sec({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (<section className="report-section"><h2>{n}. {title}</h2>{children}</section>);
}

export function ReportView({ checkins, period, lang, demo = false, endDate, extra: extraAll }: { checkins: DailyCheckin[]; period: ReportPeriod; lang: Lang; demo?: boolean; endDate?: string; extra?: AllReportData }) {
  const t = T[lang];
  // Calendar period ending today (or endDate): denominator is the full
  // window, so sparse logging is shown honestly, never hidden.
  const win = reportWindow(period, endDate);
  const { start, end, daysInPeriod } = win;
  const data = [...checkins]
    .filter((c) => inReportWindow(c.date, win))
    .sort((a, b) => a.date.localeCompare(b.date));
  const d = aggregate(data, daysInPeriod);
  const cards = patternCards(data);
  const notes = data.filter((c) => c.note);
  const extra = filterAllData(extraAll ?? emptyAllData(), start, end);
  const summary = buildSummary({ d, extra, daysInPeriod }, lang);
  const sleepLogMean = meanNum(extra.sleepLogs.map((x) => x.hours));
  const moodCounts = topCounts(extra.moodLogs.map((x) => x.mood), 5);
  const keywords = noteKeywords(extra.notes);
  const kindLabel = (k: string) => ({ cbt: 'CBT', quick: lang === 'bn' ? 'Quick নোট' : 'Quick note', faith: lang === 'bn' ? 'কৃতজ্ঞতা/বিশ্বাস নোট' : 'Faith/gratitude note', reflection: lang === 'bn' ? 'প্রতিফলন' : 'Reflection', checkin: 'Check-in' } as Record<string, string>)[k] ?? k;
  return (<article className="report" lang={lang === 'bn' ? 'bn' : 'en'}>
    <header className="report-cover">
      {demo && <p className="demo-banner">{t.demo}</p>}
      <h1>{t.title}</h1>
      <p>{{ week: lang === 'bn' ? 'সাপ্তাহিক' : 'Weekly', month: lang === 'bn' ? 'মাসিক' : 'Monthly', year: lang === 'bn' ? 'বার্ষিক' : 'Yearly' }[period]} · {start} → {end} · {t.logged(d.daysLogged, d.daysInPeriod)}</p>
      <p className="disclaimer">{t.disclaimer}</p>
      <button className="no-print" onClick={() => window.print()}>{t.print}</button>
    </header>
    <Sec n={1} title={t.s[0]}>{summary.map((para, i) => <p key={i}>{para}</p>)}</Sec>
    <Sec n={2} title={t.s[1]}><p>{lang === 'bn' ? 'মেজাজ' : 'Mood'} {round1(d.moodMean) ?? '–'}/10 · {lang === 'bn' ? 'উদ্বেগ' : 'Anxiety'} {round1(d.anxietyMean) ?? '–'}/10 · {lang === 'bn' ? 'প্যানিক' : 'Panic'} {d.panicTotal} ({d.panicDays} {lang === 'bn' ? 'দিন' : 'days'}) · {lang === 'bn' ? 'ঘুম' : 'Sleep'} {round1(d.sleepMean) ?? '–'}h</p>
      <p>{lang === 'bn' ? 'সেরা দিন' : 'Best'}: {d.bestDay?.date} ({d.bestDay?.mood}) · {lang === 'bn' ? 'কঠিন দিন' : 'Hardest'}: {d.worstDay?.date} ({d.worstDay?.mood})</p><p>{lang === 'bn' ? 'উৎস' : 'Sources'}: {lang === 'bn' ? 'চেক-ইন' : 'check-ins'} {d.daysLogged}/{daysInPeriod} · CBT {extra.notes.filter((x) => x.kind === 'cbt').length} · quick {extra.notes.filter((x) => x.kind === 'quick').length} · {lang === 'bn' ? 'অন্যান্য নোট' : 'other notes'} {extra.notes.filter((x) => x.kind !== 'cbt' && x.kind !== 'quick').length} · {lang === 'bn' ? 'ট্র্যাকার এপিসোড' : 'tracker episodes'} {extra.trackerEpisodes.length} · {lang === 'bn' ? 'ঘুম লগ' : 'sleep logs'} {extra.sleepLogs.length} · {lang === 'bn' ? 'মেজাজ লগ' : 'mood logs'} {extra.moodLogs.length} · Drama {extra.drama.length}</p></Sec>
    <Sec n={3} title={t.s[2]}><TrendDots data={data} pick={(c) => c.anxietyAvg} color="#d97757" label={lang === 'bn' ? 'উদ্বেগ' : 'Anxiety'} />
      {moodCounts.length ? <p>{lang === 'bn' ? 'মেজাজের লগ' : 'Mood logs'}: {moodCounts.map(([k, v]) => `${k} (${v})`).join(', ')}</p> : null}<TrendDots data={data} pick={(c) => c.mood} color="#2f7f76" label={lang === 'bn' ? 'মেজাজ' : 'Mood'} /></Sec>
    <Sec n={4} title={t.s[3]}><p>{lang === 'bn' ? `গড় ঘুম ${round1(d.sleepMean ?? sleepLogMean) ?? '–'} ঘণ্টা (${extra.sleepLogs.length}টি ঘুমের লগ)। ঘুম আলাদাভাবে রাখা হয় — এটি সরে থাকা (Withdrawal) নয়।` : `Average sleep ${round1(d.sleepMean ?? sleepLogMean) ?? '–'} hours (${extra.sleepLogs.length} sleep-log entries). Sleep is tracked separately — it is not Withdrawal.`}</p>
      <TrendDots data={data} pick={(c) => c.sleepHours} color="#7fb3c8" label={lang === 'bn' ? 'ঘুম (ঘণ্টা)' : 'Sleep hours'} /></Sec>
    <Sec n={5} title={t.s[4]}><StackedDays data={data} labels={t.modes} />
      <table><tbody>{TIME_MODES.map((m) => <tr key={m}><td>{t.modes[m]}</td><td>{round1(d.timeAvgHours[m]) ?? '–'}h/{lang === 'bn' ? 'দিন' : 'day'}</td><td>{round1(d.timePct[m]) ?? '–'}% {lang === 'bn' ? 'জেগে থাকা সময়' : 'waking'}</td></tr>)}</tbody></table></Sec>
    <Sec n={6} title={t.s[5]}>{egogramBarsReady(d) ? <EgogramBars means={Object.fromEntries(Object.entries(d.egogramMean).map(([k, v]) => [k, (d.egogramStateDays[k as keyof typeof d.egogramStateDays] ?? 0) >= 5 ? v : null]))} labels={t.ego} /> : <p>{t.collecting}</p>}
      <p>{lang === 'bn' ? 'আজকের ইগো-স্টেটের শক্তি, স্বাধীন ০–৪ গড় — আদর্শ প্রোফাইল নেই; নমনীয়ভাবে ব্যবহার করতে পারাই সুস্থতা।' : "Today's ego-state energy, independent 0–4 means — no ideal profile; flexible access is health."}</p></Sec>
    <Sec n={7} title={t.s[6]}><p>{lang === 'bn' ? 'এপিসোড' : 'Episodes'}: {d.panicTotal}. {lang === 'bn' ? 'জায়গা' : 'Places'}: {d.topPlaces.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}. {lang === 'bn' ? 'অনুভূতি' : 'Sensations'}: {d.topSensations.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}. {lang === 'bn' ? 'যা সাহায্য করেছে' : 'Helped'}: {d.topHelped.map(([k, v]) => `${k} (${v})`).join(', ') || '–'}. {lang === 'bn' ? 'এপিসোডের পর বিশ্বাস কমা' : 'Belief drop after episodes'}: {round1(d.beliefDrop) ?? '–'} {lang === 'bn' ? 'পয়েন্ট' : 'points'}. {lang === 'bn' ? 'এড়িয়ে চলার দিন' : 'Avoidance days'}: {d.avoidanceDays}, {lang === 'bn' ? 'এগিয়ে যাওয়ার দিন' : 'approach days'}: {d.approachDays}.</p>
      <p>{lang === 'bn' ? 'এপিসোড ট্র্যাকার' : 'Episode tracker'}: {extra.trackerEpisodes.length} {lang === 'bn' ? 'এন্ট্রি' : 'entries'}{extra.trackerEpisodes.length ? ` · ${lang === 'bn' ? 'গড় তীব্রতা' : 'avg intensity'} ${round1(meanNum(extra.trackerEpisodes.map((e) => e.intensity))) ?? '–'}/10 · ${lang === 'bn' ? 'লক্ষণ' : 'symptoms'}: ${topCounts(extra.trackerEpisodes.flatMap((e) => e.symptoms)).map(([k, v]) => `${k} (${v})`).join(', ') || '–'}` : ''}</p>
      {extra.trackerEpisodes.map((e, i) => <p key={i}>{e.date} · {e.intensity}/10 · {e.symptoms.join(', ')}{e.context ? ` · ${e.context}` : ''}{e.afterwards ? ` · ${lang === 'bn' ? 'পরে' : 'after'}: ${e.afterwards}` : ''}{e.minutesToNormal != null ? ` · ${e.minutesToNormal} min` : ''}</p>)}</Sec>
    <Sec n={8} title={t.s[7]}>{cards.length ? cards.map((c) => <p key={c.id} className="pattern-card">{cardText(c, lang)}</p>) : <p>{t.noPatterns}</p>}</Sec>
    <Sec n={9} title={t.s[8]}><p>{t.lackingsQ}</p></Sec>
    <Sec n={10} title={t.s[9]}><p>{t.woop}</p></Sec>
    {/* notes timeline */}
    <Sec n={11} title={t.s[10]}>
      {keywords.length ? <p>{lang === 'bn' ? 'বারবার আসা শব্দ (শুধু হিসাব)' : 'Repeated words (counts only)'}: {keywords.map(([k, v]) => `"${k}" (${v})`).join(', ')}</p> : null}
      {extra.notes.length ? extra.notes.map((n, i) => <p key={i}><strong>{n.date} · {kindLabel(n.kind)}</strong>{n.feelings?.length ? ` · ${n.feelings.join(', ')}` : ''}{n.intensity != null ? ` · ${n.intensity}/10` : ''}<br />{n.text}</p>) : <p>{lang === 'bn' ? 'এই সময়ে কোনো নোট নেই।' : 'No notes in this period.'}</p>}
      {notes.map((c) => <p key={c.date}><strong>{c.date} · Check-in</strong><br />{c.note}</p>)}
    </Sec>
    <Sec n={12} title={t.s[11]}>
      {extra.drama.length ? <><p>{extra.drama.length} {lang === 'bn' ? 'অনুশীলন' : 'practices'} · {extra.drama.filter((x) => x.exited).length} {lang === 'bn' ? 'বার Adult সাড়ায় বেরিয়ে এসেছেন' : 'Adult exits'} · {lang === 'bn' ? 'ভূমিকা' : 'roles'}: {topCounts(extra.drama.map((x) => x.enteredAs)).map(([k, v]) => `${k} (${v})`).join(', ')}</p>
      {extra.drama.map((x, i) => <p key={i}>{x.date} · {x.enteredAs} → {x.path.join(' → ')}{x.exited ? ' · exit ✓' : ''}{x.trigger ? ` · ${x.trigger}` : ''}</p>)}</> : <p>{lang === 'bn' ? 'এই সময়ে Drama Triangle অনুশীলন নেই।' : 'No Drama Triangle practice in this period.'}</p>}
    </Sec>
    <Sec n={13} title={t.s[12]}><p className="disclaimer">{t.disclaimer}</p></Sec>
  </article>);
}
