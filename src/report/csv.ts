import { TIME_MODES, type DailyCheckin } from './types';
const esc = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // formula-injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function checkinsToCsv(checkins: DailyCheckin[]): string {
  const head = ['date', 'sleep_hours', 'sleep_quality', 'mood', 'anxiety_avg', 'anxiety_peak', 'panic_count', 'caffeine', 'avoidance', 'approach',
    ...TIME_MODES.map((m) => `${m}_hours`), 'CP', 'NP', 'A', 'FC', 'AC', 'note'];
  const rows = [...checkins].sort((a, b) => a.date.localeCompare(b.date)).map((c) => {
    const egoVal = (s: string) => c.egogram?.answers.find((a) => a.state === s)?.value ?? '';
    return [c.date, c.sleepHours, c.sleepQuality, c.mood, c.anxietyAvg, c.anxietyPeak, c.panicCount, c.caffeine,
      c.avoidance, c.approach, ...TIME_MODES.map((m) => (c.timeStructuring ? +(c.timeStructuring.allocations[m] / 60).toFixed(2) : '')),
      egoVal('CP'), egoVal('NP'), egoVal('A'), egoVal('FC'), egoVal('AC'), c.note ?? ''].map(esc).join(',');
  });
  return [head.join(','), ...rows].join('\n');
}
export function downloadCsv(checkins: DailyCheckin[], filename = 'panic-support-checkins.csv') {
  const url = URL.createObjectURL(new Blob(['\ufeff' + checkinsToCsv(checkins)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

import type { AllReportData } from './allData';
/** Full CSV: check-ins plus notes/episodes/sleep/mood/drama sections. */
export function allDataToCsv(checkins: DailyCheckin[], extra: AllReportData): string {
  const parts = ['# checkins', checkinsToCsv(checkins), '', '# notes', 'date,kind,feelings,intensity,text',
    ...extra.notes.map((n) => [n.date, n.kind, (n.feelings ?? []).join('; '), n.intensity ?? '', n.text].map(esc).join(',')),
    '', '# tracker_episodes', 'date,intensity,symptoms,context,afterwards,classification,minutes_to_normal',
    ...extra.trackerEpisodes.map((e) => [e.date, e.intensity, e.symptoms.join('; '), e.context, e.afterwards, e.classification, e.minutesToNormal ?? ''].map(esc).join(',')),
    '', '# sleep_logs', 'date,hours,quality',
    ...extra.sleepLogs.map((s) => [s.date, s.hours, s.quality].map(esc).join(',')),
    '', '# mood_logs', 'date,mood',
    ...extra.moodLogs.map((m) => [m.date, m.mood].map(esc).join(',')),
    '', '# drama_practice', 'date,entered_as,path,exited,trigger',
    ...extra.drama.map((x) => [x.date, x.enteredAs, x.path.join(' > '), x.exited, x.trigger].map(esc).join(','))];
  return parts.join('\n');
}
export function downloadAllCsv(checkins: DailyCheckin[], extra: AllReportData, filename = 'panic-support-report.csv') {
  const url = URL.createObjectURL(new Blob(['\ufeff' + allDataToCsv(checkins, extra)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
