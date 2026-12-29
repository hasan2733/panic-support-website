// CSV headers and enum values stay English on purpose: the export is
// machine-readable data, not display text, so it is not localized.
import { TIME_MODES, type DailyCheckin, type Lang, type ReportPeriod } from './types';
import { filterAllData, type AllReportData } from './allData';
import { reportWindow } from './window';
import { reportExportFilename } from './filename';
import {
  episodePatterns,
  type EpisodePatterns,
} from './episodePatterns';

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

/**
 * Pattern-intelligence summary as CSV (#432): every row carries its
 * denominator, answered/missing counts and share, plus the overall
 * total and uncertainty tier — never a bare count that could be read
 * as a rate. Descriptive only, from the user's own logs.
 */
export function patternIntelligenceToCsv(p: EpisodePatterns): string {
  const head =
    'field,label,count,denominator,answered,missing,share_of_answered,recurring,total_panic_episodes,uncertainty_tier';
  const row = (
    field: string,
    label: string,
    count: number,
    denominator: number,
    answered: number,
    missing: number,
    share: number,
    recurring: boolean,
  ) =>
    [
      field,
      label,
      count,
      denominator,
      answered,
      missing,
      denominator ? share.toFixed(3) : '',
      recurring ? 'yes' : 'no',
      p.total,
      p.tier,
    ]
      .map(esc)
      .join(',');
  const rows: string[] = [head];
  const dist = (
    field: string,
    d: EpisodePatterns['intensity'],
  ) => {
    for (const b of d.bands) {
      rows.push(
        row(field, b.id, b.count, d.answered, d.answered, d.missing, b.share, false),
      );
    }
  };
  const rec = (field: string, r: EpisodePatterns['context']) => {
    for (const e of r.entries) {
      rows.push(
        row(field, e.label, e.count, e.denominator, r.answered, r.missing, e.share, e.recurring),
      );
    }
  };
  dist('intensity_band', p.intensity);
  dist('duration_band', p.duration);
  rec('time_of_day', p.timeOfDay);
  rec('weekday', p.weekday);
  rec('context', p.context);
  rec('symptoms', p.symptoms);
  rec('helped', p.helped);
  return rows.join('\n');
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
    ...(window ? [`# period,${window.start},${window.end}`, '# previous_period_comparison,excluded_from_csv_this_period_only'] : []),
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
    '', '# pattern_intelligence_denominators_and_missingness',
    patternIntelligenceToCsv(
      episodePatterns(
        extra.trackerEpisodes.map((e) => ({
          date: e.date,
          hour: e.hour,
          classification: e.classification,
          intensity: e.intensity,
          minutesToNormal: e.minutesToNormal,
          context: e.context,
          symptoms: e.symptoms,
          // Tracker rows carry no whatHelped field; helped stays
          // honestly unanswered (missing = total) in this export.
        })),
        window
          ? { start: window.start, end: window.end, loggedDates: rows.map((c) => c.date) }
          : {
              start: extra.trackerEpisodes.map((e) => e.date).sort()[0] ?? '1970-01-01',
              end:
                extra.trackerEpisodes.map((e) => e.date).sort()[
                  extra.trackerEpisodes.length - 1
                ] ?? '1970-01-01',
              loggedDates: rows.map((c) => c.date),
            },
      ),
    ),
    '', '# chat_counts_only_no_content', 'date,user_messages,assistant_messages',
    ...(extra.chatDays ?? []).map((c) => [c.date, c.user, c.assistant].map(esc).join(',')),
  ];
  return parts.join('\n');
}

export function downloadAllCsv(
  checkins: DailyCheckin[],
  extra: AllReportData,
  opts?: { period?: ReportPeriod; endDate?: string; filename?: string; lang?: Lang },
) {
  const win = opts?.period ? reportWindow(opts.period, opts.endDate) : undefined;
  // Shared dated filename with the PDF export (#326); ASCII-safe in EN/BN.
  const filename = opts?.filename
    ?? (win
      ? reportExportFilename(
          { period: opts!.period!, start: win.start, end: win.end, lang: opts?.lang },
          'csv',
        )
      : 'panic-support-report.csv');
  const url = URL.createObjectURL(new Blob(
    ['\ufeff' + allDataToCsv(checkins, extra, win)],
    { type: 'text/csv;charset=utf-8' },
  ));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
