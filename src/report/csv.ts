// CSV headers and enum values stay English on purpose: the export is
// machine-readable data, not display text, so it is not localized.
import { TIME_MODES, type DailyCheckin, type ReportPeriod } from './types';
import { filterAllData, type AllReportData } from './allData';
import { reportWindow } from './window';

const esc = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // formula-injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function checkinsToCsv(checkins: DailyCheckin[]): string {
  const head = ['date', 'sleep_hours', 'sleep_quality', 'mood', 'anxiety_avg', 'anxiety_peak', 'panic_count', 'caffeine', 'avoidance', 'approach',
    ...TIME_MODES.map((m) => `${m}_hours`), 'CP', 'NP', 'A', 'FC', 'AC',
    ...TIME_MODES.map((m) => `followup_${m}`), 'note'];
  const rows = [...checkins].sort((a, b) => a.date.localeCompare(b.date)).map((c) => {
    const egoVal = (s: string) => c.egogram?.answers.find((a) => a.state === s)?.value ?? '';
    const hasTime = c.timeStructuring && TIME_MODES.some((m) => (c.timeStructuring!.allocations[m] ?? 0) > 0);
    return [c.date, c.sleepHours, c.sleepQuality, c.mood, c.anxietyAvg, c.anxietyPeak, c.panicCount, c.caffeine,
      c.avoidance, c.approach, ...TIME_MODES.map((m) => (hasTime ? +(c.timeStructuring!.allocations[m] / 60).toFixed(2) : '')),
      egoVal('CP'), egoVal('NP'), egoVal('A'), egoVal('FC'), egoVal('AC'),
      ...TIME_MODES.map((m) => c.followUps?.[m] ?? ''), c.note ?? ''].map(esc).join(',');
  });
  return [head.join(','), ...rows].join('\n');
}

export function downloadCsv(checkins: DailyCheckin[], filename = 'panic-support-checkins.csv') {
  const url = URL.createObjectURL(new Blob(['\ufeff' + checkinsToCsv(checkins)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

/**
 * Full CSV: check-ins plus notes/episodes/sleep/mood/drama/practice/
 * exposure/chat-count sections. When a window is given, every section
 * is restricted to that period — the CSV always matches the report on
 * screen. Chat is counts only; content is never exported here.
 */
export function allDataToCsv(
  checkins: DailyCheckin[],
  extraIn: AllReportData,
  window?: { start: string; end: string },
): string {
  const inP = (d: string) => !window || (d >= window.start && d <= window.end);
  const rows = checkins.filter((c) => inP(c.date));
  const extra = window ? filterAllData(extraIn, window.start, window.end) : extraIn;
  const parts = [
    ...(window ? [`# period,${window.start},${window.end}`] : []),
    '# checkins', checkinsToCsv(rows), '',
    '# notes', 'date,kind,feelings,intensity,text,subkind,thought_tags,behaviors',
    ...extra.notes.map((n) => [n.date, n.kind, (n.feelings ?? []).join('; '), n.intensity ?? '', n.text,
      n.subkind ?? '', (n.thoughtTags ?? []).join('; '), (n.behaviors ?? []).join('; ')].map(esc).join(',')),
    '', '# tracker_episodes', 'date,intensity,symptoms,context,afterwards,classification,minutes_to_normal,id,linked_checkin_date',
    ...extra.trackerEpisodes.map((e) => [e.date, e.intensity, e.symptoms.join('; '), e.context, e.afterwards,
      e.classification, e.minutesToNormal ?? '', e.id ?? '', e.linkedCheckinDate ?? ''].map(esc).join(',')),
    '', '# sleep_logs', 'date,hours,quality',
    ...extra.sleepLogs.map((s) => [s.date, s.hours, s.quality].map(esc).join(',')),
    '', '# mood_logs', 'date,mood',
    ...extra.moodLogs.map((m) => [m.date, m.mood].map(esc).join(',')),
    '', '# drama_practice', 'date,entered_as,path,exited,trigger',
    ...extra.drama.map((x) => [x.date, x.enteredAs, x.path.join(' > '), x.exited, x.trigger].map(esc).join(',')),
    '', '# practice_sessions', 'date,kind,technique_id,minutes',
    ...(extra.practice ?? []).map((p) => [p.date, p.kind, p.techniqueId, p.minutes ?? ''].map(esc).join(',')),
    '', '# exposure_attempts', 'step_title,expected_fear,date,fear_before,fear_after',
    ...(extra.exposure ?? []).flatMap((s) => s.attempts.map((a) =>
      [s.title, s.fear, a.date, a.before, a.after].map(esc).join(','))),
    '', '# chat_counts_only_no_content', 'date,user_messages,assistant_messages',
    ...(extra.chatDays ?? []).map((c) => [c.date, c.user, c.assistant].map(esc).join(',')),
  ];
  return parts.join('\n');
}

export function downloadAllCsv(
  checkins: DailyCheckin[],
  extra: AllReportData,
  opts?: { period?: ReportPeriod; endDate?: string; filename?: string },
) {
  const win = opts?.period ? reportWindow(opts.period, opts.endDate) : undefined;
  const filename = opts?.filename
    ?? (win ? `panic-support-report-${opts!.period}-${win.start}-to-${win.end}.csv` : 'panic-support-report.csv');
  const url = URL.createObjectURL(new Blob(
    ['\ufeff' + allDataToCsv(checkins, extra, win)],
    { type: 'text/csv;charset=utf-8' },
  ));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
