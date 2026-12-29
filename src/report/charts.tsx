import { useId } from 'react';
import type { DailyCheckin, Lang, TimeMode } from './types';
import { TIME_MODES } from './types';
import { hasRealTime, mean } from './aggregate';
import { formatReportDate } from './labels';

const MODE_COLORS: Record<TimeMode, string> = {
  withdrawal: '#94a3b8', rituals: '#a7c4a0', pastimes: '#7fb3c8', activities: '#2f7f76', games: '#d97757', intimacy: '#8b7bb8',
};

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const DAY = 86400000;

export interface TrendPoint { date: string; label: string; value: number }

/**
 * Points for a trend chart, positioned by real calendar date (never by
 * row index, so gaps stay visible). Spans over ~3 months are averaged
 * into monthly buckets so a yearly report is 12 points, not 365.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, unit-tested
export function trendPoints(
  data: DailyCheckin[],
  pick: (c: DailyCheckin) => number | null,
  window?: { start: string; end: string },
): { points: TrendPoint[]; start: string; end: string; monthly: boolean } {
  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const start = window?.start ?? sorted[0]?.date ?? '';
  const end = window?.end ?? sorted[sorted.length - 1]?.date ?? '';
  const spanDays = start && end ? Math.round((dayMs(end) - dayMs(start)) / DAY) + 1 : 0;
  const monthly = spanDays > 92;
  if (!monthly) {
    return {
      start, end, monthly,
      points: sorted
        .map((c) => ({ date: c.date, label: c.date, value: pick(c) }))
        .filter((p): p is TrendPoint => p.value != null && Number.isFinite(p.value)),
    };
  }
  const buckets = new Map<string, number[]>();
  for (const c of sorted) {
    const v = pick(c);
    if (v == null || !Number.isFinite(v)) continue;
    const key = c.date.slice(0, 7); // YYYY-MM
    buckets.set(key, [...(buckets.get(key) ?? []), v]);
  }
  return {
    start, end, monthly,
    points: [...buckets.entries()].sort().map(([month, vs]) => ({
      date: `${month}-15`,
      label: month,
      value: mean(vs) ?? 0,
    })),
  };
}

/**
 * Text alternative for the SVG charts: the same values as a table
 * behind a toggle, so nothing is hover-only (<title> tooltips are
 * not reliably exposed to keyboard or screen-reader users).
 * Cells carry data-label so the stacked small-phone layout in
 * report.css (#250) keeps each value's column name visible.
 */
function ChartDataTable({ lang, head, rows }: {
  lang: Lang; head: string[]; rows: (string | number)[][];
}) {
  return (
    <details style={{ fontSize: 12, marginTop: 6 }}>
      <summary style={{ cursor: 'pointer' }}>
        {lang === 'bn' ? 'চার্টের তথ্য সংখ্যায় দেখুন' : 'View chart data as numbers'}
      </summary>
      <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
      <table style={{ borderCollapse: 'collapse', marginTop: 6, width: '100%', maxWidth: '100%' }}>
        <caption className="report-sr-only">
          {lang === 'bn' ? 'চার্টের তথ্য সংখ্যায়' : 'Chart data as numbers'}
        </caption>
        <thead><tr>{head.map((h) => <th key={h} scope="col" style={{ textAlign: 'left', paddingRight: 12 }}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => (j === 0
              ? <th key={j} scope="row" style={{ textAlign: 'left', paddingRight: 8, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{c}</th>
              : <td key={j} data-label={head[j]} style={{ paddingRight: 8, overflowWrap: 'anywhere' }}>{c}</td>))}</tr>
          ))}
        </tbody>
      </table>
      </div>
    </details>
  );
}

export function TrendDots({ data, pick, color, label, window, unit, lang = 'en' }: {
  data: DailyCheckin[];
  pick: (c: DailyCheckin) => number | null;
  color: string;
  label: string;
  window?: { start: string; end: string };
  unit?: string;
  lang?: Lang;
}) {
  const baseId = useId();
  const bn = lang === 'bn';
  const w = 640, h = 132, pad = 30;
  const { points, start, end, monthly } = trendPoints(data, pick, window);
  if (!points.length || !start || !end) return null;
  // Y scale fits the data: sleep over 10h is shown, never clipped.
  const maxV = Math.max(10, Math.ceil(Math.max(...points.map((p) => p.value))));
  const t0 = dayMs(start), t1 = Math.max(dayMs(end), t0 + DAY);
  const x = (date: string) => pad + ((dayMs(date) - t0) / (t1 - t0)) * (w - pad * 2);
  const y = (v: number) => h - pad - (v / maxV) * (h - pad * 2);
  const grid = [0, maxV / 2, maxV];
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const vals = points.map((p) => p.value);
  const minVal = Math.round(Math.min(...vals) * 10) / 10;
  const maxVal = Math.round(Math.max(...vals) * 10) / 10;
  const lastPoint = points[points.length - 1];
  const lastVal = Math.round(lastPoint.value * 10) / 10;
  const u = unit ?? '';
  const summary = bn
    ? `${label}: ${formatReportDate(start, lang)} থেকে ${formatReportDate(end, lang)} পর্যন্ত ${points.length}টি ${monthly ? 'মাসিক গড়' : 'তথ্যবিন্দু'}; সর্বনিম্ন ${minVal}${u}, সর্বোচ্চ ${maxVal}${u}, সর্বশেষ (${formatReportDate(lastPoint.label, lang)}) ${lastVal}${u}।`
    : `${label}: ${points.length} ${monthly ? 'monthly average' : 'data'} point${points.length === 1 ? '' : 's'} from ${formatReportDate(start, lang)} to ${formatReportDate(end, lang)}; range ${minVal}${u} to ${maxVal}${u}, latest (${formatReportDate(lastPoint.label, lang)}) ${lastVal}${u}.`;
  return (<figure className="report-figure">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={`${titleId} ${descId}`} style={{ width: '100%' }}>
      <title id={titleId}>{label}</title>
      <desc id={descId}>{summary}</desc>
      {grid.map((g) => <g key={g}><line x1={pad} x2={w - pad} y1={y(g)} y2={y(g)} stroke="#e2e8f0" /><text x={2} y={y(g) + 4} fontSize="10" fill="#64748b">{Number.isInteger(g) ? g : g.toFixed(1)}</text></g>)}
      {points.length > 1 && <polyline fill="none" stroke={color} strokeWidth="2" points={points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} />}
      {points.map((p) => <circle key={p.label} cx={x(p.date)} cy={y(p.value)} r="3.5" fill={color}><title>{formatReportDate(p.label, lang)}: {Math.round(p.value * 10) / 10}{unit ?? ''}{monthly ? (bn ? ' (মাসিক গড়)' : ' (monthly average)') : ''}</title></circle>)}
      <text x={pad} y={h - 6} fontSize="10" fill="#64748b">{formatReportDate(start, lang)}</text>
      <text x={w - pad} y={h - 6} fontSize="10" fill="#64748b" textAnchor="end">{formatReportDate(end, lang)}</text>
      <text x={w / 2} y={12} fontSize="11" fontWeight="600" fill="#334155" textAnchor="middle">{label}{monthly ? (bn ? ' · মাসিক' : ' · monthly') : ''}</text>
    </svg>
    <ChartDataTable lang={lang}
      head={[bn ? 'তারিখ' : 'Date', label]}
      rows={points.map((pt) => [formatReportDate(pt.label, lang), `${Math.round(pt.value * 10) / 10}${unit ?? ''}${monthly ? (bn ? ' (মাসিক গড়)' : ' (monthly average)') : ''}`])} />
    <figcaption className="report-chart-summary">{summary}</figcaption>
  </figure>);
}

interface StackRow { label: string; shares: Record<TimeMode, number>; hours: Record<TimeMode, number> }

/**
 * Stacked time rows. Daily rows for up to a month; beyond that,
 * monthly average rows (a year is 12 rows, never 365). All-zero /
 * unfilled days are excluded, not drawn as empty real days.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure helper, unit-tested
export function stackedRows(data: DailyCheckin[]): StackRow[] {
  const days = [...data].filter(hasRealTime).sort((a, b) => a.date.localeCompare(b.date));
  const toRow = (label: string, list: DailyCheckin[]): StackRow => {
    const shares = {} as Record<TimeMode, number>;
    const hours = {} as Record<TimeMode, number>;
    for (const m of TIME_MODES) {
      shares[m] = mean(list.map((c) => (c.timeStructuring!.wakingMinutes
        ? c.timeStructuring!.allocations[m] / c.timeStructuring!.wakingMinutes : null))) ?? 0;
      hours[m] = mean(list.map((c) => c.timeStructuring!.allocations[m] / 60)) ?? 0;
    }
    return { label, shares, hours };
  };
  if (days.length <= 31) return days.map((c) => toRow(c.date.slice(5), [c]));
  const byMonth = new Map<string, DailyCheckin[]>();
  for (const c of days) {
    const key = c.date.slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), c]);
  }
  return [...byMonth.entries()].sort().map(([month, list]) => toRow(month, list));
}

export function StackedDays({ data, labels, lang = 'en' }: { data: DailyCheckin[]; labels: Record<TimeMode, string>; lang?: Lang }) {
  const baseId = useId();
  const bn = lang === 'bn';
  const rows = stackedRows(data);
  if (!rows.length) return null;
  const w = 640, rowH = 18, h = rows.length * rowH + 8;
  const chartLabel = bn ? 'প্রতিদিনের সময়-বিন্যাস' : 'Time structuring per day';
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const topMode = [...TIME_MODES].sort(
    (a, b) =>
      (mean(rows.map((r) => r.shares[b])) ?? 0) -
      (mean(rows.map((r) => r.shares[a])) ?? 0),
  )[0];
  const topPct = Math.round((mean(rows.map((r) => r.shares[topMode])) ?? 0) * 100);
  const summary = bn
    ? `${rows.length}টি সারি (${rows[0].label} থেকে ${rows[rows.length - 1].label}); গড়ে সবচেয়ে বেশি সময়: ${labels[topMode]} (${topPct}%)।`
    : `${rows.length} row${rows.length === 1 ? '' : 's'} (${rows[0].label} to ${rows[rows.length - 1].label}); largest average share: ${labels[topMode]} (${topPct}%).`;
  return (<figure className="report-figure">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={`${titleId} ${descId}`} style={{ width: '100%' }}>
      <title id={titleId}>{chartLabel}</title>
      <desc id={descId}>{summary}</desc>
      {rows.map((row, i) => {
        let x = 86;
        const totalShare = TIME_MODES.reduce((a, m) => a + row.shares[m], 0) || 1;
        return (<g key={row.label}><text x={0} y={i * rowH + 13} fontSize="10" fill="#475569">{row.label}</text>
          {TIME_MODES.map((m) => { const segW = (row.shares[m] / totalShare) * (w - 90); const r = <rect key={m} x={x} y={i * rowH + 2} width={Math.max(segW, 0)} height={rowH - 5} fill={MODE_COLORS[m]}><title>{labels[m]}: {row.hours[m].toFixed(1)}{bn ? ' ঘণ্টা' : 'h'}</title></rect>; x += segW; return r; })}
        </g>);
      })}
    </svg>
    <ul className="report-legend" aria-label={bn ? 'সময়-বিন্যাসের রঙ নির্দেশিকা' : 'Time structuring legend'}>
      {TIME_MODES.map((m) => <li key={m}><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, background: MODE_COLORS[m], borderRadius: 2, marginRight: 4 }} />{labels[m]}</li>)}
    </ul>
    <ChartDataTable lang={lang}
      head={[bn ? 'দিন' : 'Day', ...TIME_MODES.map((m) => labels[m])]}
      rows={rows.map((row) => [row.label, ...TIME_MODES.map((m) => `${row.hours[m].toFixed(1)}${bn ? ' ঘণ্টা' : 'h'}`)])} />
    <figcaption className="report-chart-summary">{summary}</figcaption>
  </figure>);
}

export function EgogramBars({ means, ghost, labels, lang = 'en' }: { means: Record<string, number | null>; ghost?: Record<string, number | null>; labels: Record<string, string>; lang?: Lang }) {
  const baseId = useId();
  const bn = lang === 'bn';
  const states = ['CP', 'NP', 'A', 'FC', 'AC']; const w = 640, h = 190, bw = 72;
  const chartLabel = bn ? 'ইগোগ্রাম' : 'Egogram';
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const summaryParts = states.map((s) => `${s}: ${means[s] != null ? means[s]!.toFixed(1) : '–'}/4`);
  const summary = bn
    ? `ইগো-স্টেট গড় শক্তি (০–৪): ${summaryParts.join(', ')}।`
    : `Ego-state average energy (0–4): ${summaryParts.join(', ')}.`;
  return (<figure className="report-figure">
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={`${titleId} ${descId}`} style={{ width: '100%' }}>
      <title id={titleId}>{chartLabel}</title>
      <desc id={descId}>{summary}</desc>
      {states.map((s, i) => { const x = 70 + i * 112; const v = means[s] ?? 0; const g = ghost?.[s];
        return (<g key={s}>
          {g != null && <rect x={x - 6} y={150 - (g / 4) * 120} width={bw + 12} height={(g / 4) * 120} fill="none" stroke="#94a3b8" strokeDasharray="4 3" />}
          <rect x={x} y={150 - (v / 4) * 120} width={bw} height={(v / 4) * 120} rx="6" fill="#2f7f76" />
          <text x={x + bw / 2} y={142 - (v / 4) * 120} textAnchor="middle" fontSize="13" fontWeight="bold" fill="#134e4a">{means[s]?.toFixed(1) ?? '–'}</text>
          <text x={x + bw / 2} y={168} textAnchor="middle" fontSize="12" fill="#334155">{s}</text>
          <text x={x + bw / 2} y={184} textAnchor="middle" fontSize="10" fill="#64748b">{labels[s]}</text>
        </g>); })}
      <line x1={40} x2={w - 20} y1={150} y2={150} stroke="#cbd5e1" />
    </svg>
    <ChartDataTable lang={lang}
      head={[bn ? 'অবস্থা' : 'State', bn ? 'মান' : 'Value']}
      rows={states.map((st) => [`${st} — ${labels[st]}`, means[st]?.toFixed(1) ?? '–'])} />
    <figcaption className="report-chart-summary">{summary}</figcaption>
  </figure>);
}
