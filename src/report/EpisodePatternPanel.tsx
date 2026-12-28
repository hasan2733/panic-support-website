/**
 * Accessible pattern visualizations shared by the episode tracker
 * card and report §10. Inline SVG/div bars (no new dependencies),
 * every chart paired with the same numbers as text, responsive with
 * no horizontal overflow. Descriptive only — denominators and the
 * uncertainty tier are always on screen.
 */
import {
  episodePatternSummary,
  tierForField,
  timeOfDayLabel,
  uncertaintyText,
  weekdayLabel,
  type EpisodePatterns,
  type Recurrence,
} from './episodePatterns';
import type { Lang } from './types';

const BAR = '#2f7f76';
const BAR_SOFT = '#7fb3c8';

function BarRows({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; count: number; denominator: number; note?: string }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ fontSize: 13, fontWeight: 600, margin: '0 0 6px' }}>
        {title}
      </p>
      {rows.map((r) => (
        <div
          key={r.label}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(88px, 34%) 1fr auto',
            gap: 8,
            alignItems: 'center',
            fontSize: 12,
            marginBottom: 4,
          }}
        >
          <span style={{ overflowWrap: 'anywhere' }}>{r.label}</span>
          <span
            aria-hidden="true"
            style={{
              display: 'block',
              height: 10,
              borderRadius: 5,
              background: 'rgba(127,179,200,0.18)',
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                display: 'block',
                height: '100%',
                width: `${(r.count / max) * 100}%`,
                background: BAR,
                borderRadius: 5,
              }}
            />
          </span>
          <span>
            {r.count}/{r.denominator}
            {r.note ? ` · ${r.note}` : ''}
          </span>
        </div>
      ))}
    </div>
  );
}

function FrequencyBars({ p, lang }: { p: EpisodePatterns; lang: Lang }) {
  const bn = lang === 'bn';
  if (!p.frequency.length) return null;
  const w = 640;
  const h = 120;
  const pad = 26;
  const max = Math.max(1, ...p.frequency.map((b) => b.count));
  const bw = (w - pad * 2) / p.frequency.length;
  const label = bn
    ? `এপিসোডের সংখ্যা প্রতি ${p.frequencyUnit === 'day' ? 'দিন' : 'সপ্তাহ'}, মোট ${p.total}টি`
    : `Episodes per ${p.frequencyUnit}, ${p.total} in total`;
  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ fontSize: 13, fontWeight: 600, margin: '0 0 6px' }}>
        {label}
      </p>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={label}
        style={{ width: '100%', display: 'block' }}
      >
        {p.frequency.map((b, i) => {
          const bh = (b.count / max) * (h - pad * 2);
          const x = pad + i * bw;
          return (
            <g key={b.start}>
              <rect
                x={x + 1}
                y={h - pad - bh}
                width={Math.max(bw - 2, 1)}
                height={Math.max(bh, b.count ? 2 : 0)}
                rx="2"
                fill={BAR}
              >
                <title>
                  {b.start}
                  {b.end !== b.start ? `–${b.end}` : ''}: {b.count}
                  {b.state === 'logged-no-panic'
                    ? bn
                      ? ' (লগ আছে, প্যানিক নেই)'
                      : ' (logged, no panic)'
                    : b.state === 'no-log'
                      ? bn
                        ? ' (লগ নেই)'
                        : ' (no log)'
                      : ''}
                </title>
              </rect>
              {b.state === 'no-log' && (
                <circle
                  cx={x + bw / 2}
                  cy={h - pad - 3}
                  r="2"
                  fill={BAR_SOFT}
                />
              )}
            </g>
          );
        })}
        <line
          x1={pad}
          x2={w - pad}
          y1={h - pad}
          y2={h - pad}
          stroke="#cbd5e1"
        />
        <text x={pad} y={h - 6} fontSize="10" fill="#64748b">
          {p.frequency[0].start}
        </text>
        <text
          x={w - pad}
          y={h - 6}
          fontSize="10"
          fill="#64748b"
          textAnchor="end"
        >
          {p.frequency[p.frequency.length - 1].end}
        </text>
        <text x={4} y={pad - 8} fontSize="10" fill="#64748b">
          {max}
        </text>
      </svg>
      <p style={{ fontSize: 11, opacity: 0.75, margin: '2px 0 0' }}>
        {bn
          ? 'খালি দিনে ছোট বিন্দু মানে ওই দিনে কোনো লগ নেই — প্যানিক হয়নি বলে ধরে নেওয়া হয়নি।'
          : 'A dot on an empty day means nothing was logged that day — it is not read as "no panic happened".'}
      </p>
      <details style={{ fontSize: 12, marginTop: 6 }}>
        <summary style={{ cursor: 'pointer' }}>
          {bn ? 'চার্টের তথ্য সংখ্যায় দেখুন' : 'View chart data as numbers'}
        </summary>
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
        <table
          className="responsive-data-table"
          style={{
            borderCollapse: 'collapse',
            marginTop: 6,
            width: '100%',
            maxWidth: '100%',
          }}
        >
          <caption className="report-sr-only">
            {bn ? 'এপিসোডের ঘনত্ব সংখ্যায়' : 'Episode frequency as numbers'}
          </caption>
          <thead>
            <tr>
              <th scope="col" style={{ textAlign: 'left', paddingRight: 12 }}>
                {bn ? 'তারিখ' : 'Date'}
              </th>
              <th scope="col" style={{ textAlign: 'left', paddingRight: 12 }}>
                {bn ? 'এপিসোড' : 'Episodes'}
              </th>
              <th scope="col" style={{ textAlign: 'left' }}>{bn ? 'অবস্থা' : 'State'}</th>
            </tr>
          </thead>
          <tbody>
            {p.frequency.map((b) => (
              <tr key={b.start}>
                <th
                  scope="row"
                  style={{
                    textAlign: 'left',
                    paddingRight: 8,
                    whiteSpace: 'normal',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {b.start}
                  {b.end !== b.start ? `–${b.end}` : ''}
                </th>
                <td data-label={bn ? 'এপিসোড' : 'Episodes'} style={{ paddingRight: 8 }}>{b.count}</td>
                <td data-label={bn ? 'অবস্থা' : 'State'} style={{ overflowWrap: 'anywhere' }}>
                  {b.state === 'panic'
                    ? bn
                      ? 'প্যানিক লগ হয়েছে'
                      : 'panic logged'
                    : b.state === 'logged-no-panic'
                      ? bn
                        ? 'লগ আছে, প্যানিক নেই'
                        : 'logged, no panic'
                      : b.state === 'no-log'
                        ? bn
                          ? 'লগ নেই'
                          : 'no log'
                        : bn
                          ? 'জানা নেই'
                          : 'unknown'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </details>
    </div>
  );
}

export function EpisodePatternPanel({
  patterns: p,
  lang,
  period = 'period',
  symptomLabel,
}: {
  patterns: EpisodePatterns;
  lang: Lang;
  period?: 'week' | 'month' | 'period';
  symptomLabel?: (label: string) => string;
}) {
  const bn = lang === 'bn';
  const recurringNote = bn ? 'বারবার' : 'recurring';
  // No "recurring" label while that field's answered count is in the
  // insufficient tier — it would contradict the uncertainty footer.
  const noteFor = (e: { recurring: boolean; denominator: number }) =>
    e.recurring && tierForField(e.denominator, p.total) !== 'insufficient'
      ? recurringNote
      : undefined;
  const recRows = (r: Recurrence, label: (s: string) => string, top = 4) =>
    r.entries
      .filter((e) => e.count > 0)
      .slice(0, top)
      .map((e) => ({
        label: label(e.label),
        count: e.count,
        denominator: e.denominator,
        note: noteFor(e),
      }));
  const bandLabel = (kind: 'intensity' | 'duration', id: string) =>
    kind === 'intensity'
      ? bn
        ? `তীব্রতা ${id}`
        : `Intensity ${id}`
      : id === '<10'
        ? bn
          ? '10 মিনিটের কম'
          : 'Under 10 min'
        : id === '10-30'
          ? bn
            ? '10–30 মিনিট'
            : '10–30 min'
          : bn
            ? '30 মিনিটের বেশি'
            : 'Over 30 min';

  return (
    <div data-testid="episode-pattern-panel">
      {episodePatternSummary(p, lang, period).map((line, i) => (
        <p
          key={i}
          style={{ fontSize: 13.5, lineHeight: 1.55, margin: '0 0 6px' }}
        >
          {line}
        </p>
      ))}
      {p.total > 0 && (
        <>
          <FrequencyBars p={p} lang={lang} />
          <BarRows
            title={
              bn
                ? `তীব্রতা (উত্তর ${p.intensity.answered}/${p.total})`
                : `Intensity (answered ${p.intensity.answered} of ${p.total})`
            }
            rows={p.intensity.bands.map((b) => ({
              label: bandLabel('intensity', b.id),
              count: b.count,
              denominator: p.intensity.answered,
            }))}
          />
          <BarRows
            title={
              bn
                ? `স্বাভাবিক বোধ করতে সময় (উত্তর ${p.duration.answered}/${p.total})`
                : `Time to feel normal (answered ${p.duration.answered} of ${p.total})`
            }
            rows={p.duration.bands.map((b) => ({
              label: bandLabel('duration', b.id),
              count: b.count,
              denominator: p.duration.answered,
            }))}
          />
          <BarRows
            title={
              bn
                ? `দিনের সময় (সময় জানা ${p.timeOfDay.answered}/${p.total})`
                : `Time of day (time recorded for ${p.timeOfDay.answered} of ${p.total})`
            }
            rows={p.timeOfDay.entries.map((e) => ({
              label: timeOfDayLabel(e.label, lang),
              count: e.count,
              denominator: e.denominator,
              note: noteFor(e),
            }))}
          />
          {recRows(p.weekday, (s) => weekdayLabel(s, lang), 7).length > 0 && (
            <BarRows
              title={bn ? 'সপ্তাহের দিন' : 'Day of week'}
              rows={recRows(p.weekday, (s) => weekdayLabel(s, lang), 7)}
            />
          )}
          {recRows(p.context, (s) => s).length > 0 && (
            <BarRows
              title={
                bn
                  ? `আপনার লেখা পরিস্থিতি (উত্তর ${p.context.answered}/${p.total})`
                  : `Context in your words (answered ${p.context.answered} of ${p.total})`
              }
              rows={recRows(p.context, (s) => s)}
            />
          )}
          {recRows(p.symptoms, symptomLabel ?? ((s) => s)).length > 0 && (
            <BarRows
              title={
                bn
                  ? `লক্ষণ (উত্তর ${p.symptoms.answered}/${p.total})`
                  : `Symptoms (answered ${p.symptoms.answered} of ${p.total})`
              }
              rows={recRows(p.symptoms, symptomLabel ?? ((s) => s))}
            />
          )}
          {recRows(p.helped, (s) => s).length > 0 && (
            <BarRows
              title={
                bn
                  ? `যা সাহায্য করেছে বলে লিখেছেন (উত্তর ${p.helped.answered}/${p.total})`
                  : `Written as helping (answered ${p.helped.answered} of ${p.total})`
              }
              rows={recRows(p.helped, (s) => s)}
            />
          )}
        </>
      )}
      <p
        style={{
          fontSize: 11.5,
          opacity: 0.75,
          lineHeight: 1.5,
          marginTop: 10,
        }}
      >
        {uncertaintyText(p.tier, lang)}{' '}
        {bn
          ? 'এটি শুধু আপনার নিজের লগের বর্ণনা — কোনো রোগ নির্ণয় নয়, কারণের প্রমাণও নয়।'
          : 'This describes your own logs only — not a diagnosis, and not proof of cause.'}
      </p>
    </div>
  );
}
